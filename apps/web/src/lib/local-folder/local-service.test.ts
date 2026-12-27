import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { listenLocalEditorServer } from '../../../local-service/server.mjs'

const tempDirs: string[] = []
const servers: Array<{ close: () => void }> = []

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `md-local-service-`))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  for (const server of servers.splice(0))
    server.close()
  await Promise.all(tempDirs.splice(0).map(dir => fsp.rm(dir, { recursive: true, force: true })))
})

describe(`standalone local editor service`, () => {
  it(`serves the editor with a session token and confines file access`, async () => {
    const home = await makeTempDir()
    const distDir = path.join(home, `dist`)
    const articlesDir = path.join(home, `articles`)
    const configPath = path.join(home, `config.json`)
    fs.mkdirSync(distDir)
    fs.mkdirSync(articlesDir)
    fs.writeFileSync(path.join(distDir, `index.html`), `<html><head></head><body>editor</body></html>`)
    fs.writeFileSync(path.join(articlesDir, `hello.md`), `# Hello\n`)
    fs.writeFileSync(configPath, JSON.stringify({ articlesDir, port: 0 }))

    const app = await listenLocalEditorServer({ distDir, configPath, port: 0 })
    servers.push(app)
    const address = app.server.address()
    if (!address || typeof address === `string`)
      throw new Error(`Expected a TCP address`)
    const base = `http://127.0.0.1:${address.port}`

    const page = await fetch(`${base}/`)
    const html = await page.text()
    expect(page.status).toBe(200)
    expect(html).toContain(`window.__MD_LOCAL_FOLDER__`)
    const token = html.match(/"token":"([^"]+)"/)?.[1]
    expect(token).toBeTruthy()

    const denied = await fetch(`${base}/__md-local/status`)
    expect(denied.status).toBe(401)

    const status = await fetch(`${base}/__md-local/status`, {
      headers: { 'X-Md-Local-Token': token! },
    })
    expect(await status.json()).toMatchObject({ enabled: true, root: fs.realpathSync(articlesDir) })

    const file = await fetch(`${base}/__md-local/file?path=hello.md`, {
      headers: { 'X-Md-Local-Token': token! },
    })
    expect(await file.json()).toMatchObject({ content: `# Hello\n` })

    const escaped = await fetch(`${base}/__md-local/file?path=../hello.md`, {
      headers: { 'X-Md-Local-Token': token! },
    })
    expect(escaped.status).toBe(400)
  })
})
