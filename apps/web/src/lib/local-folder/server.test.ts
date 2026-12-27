import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalFolderBridge } from './server'

const tempDirs: string[] = []
const servers: Array<{ close: () => Promise<void> }> = []

async function makeTempRoot(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `md-local-bridge-`))
  tempDirs.push(dir)
  return fs.realpathSync(dir)
}

async function startBridge(root?: string) {
  const bridge = new LocalFolderBridge(`test-token`, root)
  const server = createServer((req, res) => {
    void bridge.handle(req, res).then((handled) => {
      if (!handled) {
        res.statusCode = 404
        res.end()
      }
    })
  })

  await new Promise<void>((resolve) => {
    server.listen(0, `127.0.0.1`, () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === `string`)
    throw new Error(`Failed to bind test server`)

  const close = async () => {
    bridge.close()
    await new Promise<void>((resolve, reject) => {
      server.close(err => err ? reject(err) : resolve())
    })
  }
  servers.push({ close })
  return { bridge, base: `http://127.0.0.1:${address.port}`, close }
}

async function request(
  base: string,
  pathname: string,
  options: { method?: string, token?: string | null, body?: unknown, origin?: string } = {},
) {
  const headers: Record<string, string> = {}
  if (options.token !== null)
    headers[`x-md-local-token`] = options.token ?? `test-token`
  if (options.body !== undefined)
    headers[`content-type`] = `application/json`
  if (options.origin)
    headers.origin = options.origin

  const response = await fetch(`${base}${pathname}`, {
    method: options.method ?? `GET`,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const text = await response.text()
  return { status: response.status, json: text ? JSON.parse(text) as Record<string, unknown> : null }
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()))
  await Promise.all(tempDirs.splice(0).map(dir => fsp.rm(dir, { recursive: true, force: true })))
})

describe(`localFolderBridge`, () => {
  it(`lists, reads, writes, and creates Markdown files inside the chosen folder`, async () => {
    const root = await makeTempRoot()
    await fsp.writeFile(path.join(root, `hello.md`), `# Hello\n`, `utf8`)
    const { base } = await startBridge(root)

    const listed = await request(base, `/__md-local/files`)
    expect(listed.status).toBe(200)
    expect(JSON.stringify(listed.json)).toContain(`hello.md`)

    const read = await request(base, `/__md-local/file?path=hello.md`)
    expect(read.json).toMatchObject({ path: `hello.md`, content: `# Hello\n` })

    const written = await request(base, `/__md-local/file`, {
      method: `PUT`,
      body: { path: `hello.md`, content: `# Edited\n`, baseHash: read.json?.hash },
    })
    expect(written.status).toBe(200)
    expect(await fsp.readFile(path.join(root, `hello.md`), `utf8`)).toBe(`# Edited\n`)

    const created = await request(base, `/__md-local/file`, {
      method: `POST`,
      body: { path: `new-article.md`, content: `# New\n` },
    })
    expect(created.status).toBe(201)
    expect(await fsp.readFile(path.join(root, `new-article.md`), `utf8`)).toBe(`# New\n`)
  })

  it(`refuses to overwrite a file that changed on disk`, async () => {
    const root = await makeTempRoot()
    await fsp.writeFile(path.join(root, `hello.md`), `# Hello\n`, `utf8`)
    const { base } = await startBridge(root)
    const read = await request(base, `/__md-local/file?path=hello.md`)

    await fsp.writeFile(path.join(root, `hello.md`), `# Codex\n`, `utf8`)
    const conflict = await request(base, `/__md-local/file`, {
      method: `PUT`,
      body: { path: `hello.md`, content: `# Editor\n`, baseHash: read.json?.hash },
    })

    expect(conflict.status).toBe(409)
    expect(conflict.json).toMatchObject({ conflict: true, content: `# Codex\n` })
    expect(await fsp.readFile(path.join(root, `hello.md`), `utf8`)).toBe(`# Codex\n`)
  })

  it(`rejects missing tokens, foreign origins, path escapes, and non-Markdown files`, async () => {
    const root = await makeTempRoot()
    await fsp.writeFile(path.join(root, `hello.md`), `# Hello\n`, `utf8`)
    const { base } = await startBridge(root)

    expect((await request(base, `/__md-local/status`, { token: null })).status).toBe(401)
    expect((await request(base, `/__md-local/status`, { origin: `https://evil.example` })).status).toBe(403)
    expect((await request(base, `/__md-local/file?path=../hello.md`)).status).toBe(400)
    expect((await request(base, `/__md-local/file?path=notes.txt`)).status).toBe(400)
  })
})
