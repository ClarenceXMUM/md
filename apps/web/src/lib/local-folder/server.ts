import type { IncomingMessage, ServerResponse } from 'node:http'
import { Buffer } from 'node:buffer'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  isInsideRoot,
  LocalFolderError,
  resolveExistingRoot,
  resolveMarkdownFile,
  shouldSkipDirectory,
  toRelativeMarkdownPath,
} from './paths.ts'

const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024
const TOKEN_HEADER = `x-md-local-token`

export interface LocalFolderFileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: LocalFolderFileEntry[]
}

interface WatchClient {
  res: ServerResponse
}

function hashContent(content: string): string {
  return createHash(`sha256`).update(content, `utf8`).digest(`hex`)
}

function isLoopbackAddress(address: string | undefined): boolean {
  if (!address)
    return false
  return address === `127.0.0.1`
    || address === `::1`
    || address === `::ffff:127.0.0.1`
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader)
    return false
  const host = hostHeader.replace(/:\d+$/, ``).replace(/^\[|\]$/g, ``).toLowerCase()
  return host === `localhost` || host === `127.0.0.1` || host === `::1`
}

function tokensMatch(expected: string, received: string | undefined): boolean {
  if (!received)
    return false
  const a = Buffer.from(expected)
  const b = Buffer.from(received)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > MAX_MARKDOWN_BYTES + 4096)
      throw new LocalFolderError(`Request body is too large.`, 413)
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString(`utf8`)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader(`Content-Type`, `application/json; charset=utf-8`)
  res.setHeader(`Cache-Control`, `no-store`)
  res.end(JSON.stringify(body))
}

export function createLocalFolderToken(): string {
  return randomBytes(24).toString(`hex`)
}

export class LocalFolderBridge {
  readonly token: string
  private root: string | null = null
  private watcher: fs.FSWatcher | null = null
  private clients = new Set<WatchClient>()
  private watchTimer: ReturnType<typeof setTimeout> | null = null

  constructor(token = createLocalFolderToken(), initialRoot?: string) {
    this.token = token
    if (initialRoot?.trim())
      this.setRoot(initialRoot)
  }

  getRoot(): string | null {
    return this.root
  }

  setRoot(rootPath: string): string {
    const root = resolveExistingRoot(rootPath)
    this.root = root
    this.restartWatcher()
    this.broadcast({ type: `root`, root })
    return root
  }

  close(): void {
    this.watcher?.close()
    this.watcher = null
    for (const client of this.clients)
      client.res.end()
    this.clients.clear()
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? `/`, `http://127.0.0.1`)
    if (!url.pathname.includes(`/__md-local/`))
      return false

    try {
      this.assertLocalRequest(req)
      const route = url.pathname.slice(url.pathname.indexOf(`/__md-local/`))
      await this.dispatch(req, res, route, url)
    }
    catch (err) {
      const status = err instanceof LocalFolderError ? err.status : 500
      const message = err instanceof Error ? err.message : `Local folder request failed.`
      if (!res.headersSent)
        sendJson(res, status, { error: message })
    }
    return true
  }

  private assertLocalRequest(req: IncomingMessage): void {
    if (!isLoopbackAddress(req.socket.remoteAddress))
      throw new LocalFolderError(`Local folder access is limited to this computer.`, 403)
    if (!isAllowedHost(req.headers.host))
      throw new LocalFolderError(`Local folder access is limited to localhost.`, 403)

    const origin = req.headers.origin
    if (origin) {
      try {
        const originHost = new URL(origin).hostname
        if (originHost !== `localhost` && originHost !== `127.0.0.1` && originHost !== `::1`)
          throw new LocalFolderError(`Local folder access rejected a non-local origin.`, 403)
      }
      catch (err) {
        if (err instanceof LocalFolderError)
          throw err
        throw new LocalFolderError(`Local folder access rejected an invalid origin.`, 403)
      }
    }

    const headerToken = req.headers[TOKEN_HEADER]
    const token = Array.isArray(headerToken) ? headerToken[0] : headerToken
    if (!tokensMatch(this.token, token))
      throw new LocalFolderError(`Local folder access token is missing or invalid.`, 401)
  }

  private requireRoot(): string {
    if (!this.root)
      throw new LocalFolderError(`No local folder is configured.`, 409)
    return this.root
  }

  private async dispatch(
    req: IncomingMessage,
    res: ServerResponse,
    route: string,
    url: URL,
  ): Promise<void> {
    if (req.method === `GET` && route === `/__md-local/status`) {
      sendJson(res, 200, {
        enabled: true,
        root: this.root,
        name: this.root ? path.basename(this.root) : null,
      })
      return
    }

    if (req.method === `POST` && route === `/__md-local/root`) {
      const body = JSON.parse(await readBody(req) || `{}`) as { path?: string }
      const root = this.setRoot(body.path ?? ``)
      sendJson(res, 200, { root, name: path.basename(root) })
      return
    }

    if (req.method === `GET` && route === `/__md-local/files`) {
      const root = this.requireRoot()
      sendJson(res, 200, { tree: await this.buildTree(root, root) })
      return
    }

    if (req.method === `GET` && route === `/__md-local/file`) {
      const file = await this.readMarkdown(url.searchParams.get(`path`) ?? ``)
      sendJson(res, 200, file)
      return
    }

    if (req.method === `PUT` && route === `/__md-local/file`) {
      const body = JSON.parse(await readBody(req) || `{}`) as {
        path?: string
        content?: string
        baseHash?: string
      }
      const result = await this.writeMarkdown(body.path ?? ``, body.content ?? ``, body.baseHash)
      sendJson(res, result.conflict ? 409 : 200, result)
      return
    }

    if (req.method === `POST` && route === `/__md-local/file`) {
      const body = JSON.parse(await readBody(req) || `{}`) as { path?: string, content?: string }
      const result = await this.createMarkdown(body.path ?? ``, body.content ?? ``)
      sendJson(res, 201, result)
      return
    }

    if (req.method === `GET` && route === `/__md-local/events`) {
      this.openEvents(req, res)
      return
    }

    throw new LocalFolderError(`Unknown local folder endpoint.`, 404)
  }

  private async buildTree(root: string, dir: string): Promise<LocalFolderFileEntry> {
    const entry: LocalFolderFileEntry = {
      name: dir === root ? path.basename(root) : path.basename(dir),
      path: dir === root ? `` : toRelativeMarkdownPath(root, dir) ?? path.relative(root, dir).split(path.sep).join(`/`),
      type: `directory`,
      children: [],
    }

    const items = await fsp.readdir(dir, { withFileTypes: true })
    for (const item of items) {
      const absolute = path.join(dir, item.name)
      if (item.isDirectory()) {
        if (shouldSkipDirectory(item.name))
          continue
        const child = await this.buildTree(root, absolute)
        if (child.children && child.children.length > 0)
          entry.children!.push(child)
        continue
      }
      if (!item.isFile())
        continue
      const relative = toRelativeMarkdownPath(root, absolute)
      if (!relative)
        continue
      entry.children!.push({
        name: item.name,
        path: relative,
        type: `file`,
      })
    }

    entry.children!.sort((a, b) => {
      if (a.type !== b.type)
        return a.type === `directory` ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return entry
  }

  private async readMarkdown(relativePath: string): Promise<{ path: string, content: string, hash: string }> {
    const root = this.requireRoot()
    const absolute = resolveMarkdownFile(root, relativePath)
    let real: string
    try {
      real = await fsp.realpath(absolute)
    }
    catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === `ENOENT`)
        throw new LocalFolderError(`Markdown file not found: ${relativePath}`, 404)
      throw err
    }
    if (!isInsideRoot(root, real))
      throw new LocalFolderError(`Path is outside the chosen folder: ${relativePath}`, 403)

    const stats = await fsp.stat(real)
    if (!stats.isFile())
      throw new LocalFolderError(`Path is not a file: ${relativePath}`)
    if (stats.size > MAX_MARKDOWN_BYTES)
      throw new LocalFolderError(`Markdown file is too large: ${relativePath}`, 413)

    const content = await fsp.readFile(real, `utf8`)
    return { path: relativePath, content, hash: hashContent(content) }
  }

  private async writeMarkdown(
    relativePath: string,
    content: string,
    baseHash?: string,
  ): Promise<{ path: string, content: string, hash: string, conflict: boolean }> {
    if (content.length > MAX_MARKDOWN_BYTES)
      throw new LocalFolderError(`Markdown content is too large.`, 413)

    const current = await this.readMarkdown(relativePath)
    if (baseHash && current.hash !== baseHash) {
      return { ...current, conflict: true }
    }

    const root = this.requireRoot()
    const absolute = resolveMarkdownFile(root, relativePath)
    await fsp.writeFile(absolute, content, `utf8`)
    return { path: relativePath, content, hash: hashContent(content), conflict: false }
  }

  private async createMarkdown(
    relativePath: string,
    content: string,
  ): Promise<{ path: string, content: string, hash: string }> {
    const root = this.requireRoot()
    const absolute = resolveMarkdownFile(root, relativePath)
    const parent = path.dirname(absolute)
    if (!isInsideRoot(root, parent))
      throw new LocalFolderError(`Path is outside the chosen folder: ${relativePath}`, 403)

    await fsp.mkdir(parent, { recursive: true })
    try {
      await fsp.writeFile(absolute, content, { encoding: `utf8`, flag: `wx` })
    }
    catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === `EEXIST`)
        throw new LocalFolderError(`File already exists: ${relativePath}`, 409)
      throw err
    }
    return { path: relativePath, content, hash: hashContent(content) }
  }

  private openEvents(req: IncomingMessage, res: ServerResponse): void {
    res.statusCode = 200
    res.setHeader(`Content-Type`, `text/event-stream`)
    res.setHeader(`Cache-Control`, `no-store`)
    res.setHeader(`Connection`, `keep-alive`)
    res.write(`data: ${JSON.stringify({ type: `ready` })}\n\n`)

    const client = { res }
    this.clients.add(client)
    req.on(`close`, () => {
      this.clients.delete(client)
    })
  }

  private restartWatcher(): void {
    this.watcher?.close()
    this.watcher = null
    if (!this.root)
      return

    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_event, filename) => {
        if (!filename)
          return
        const relative = toRelativeMarkdownPath(this.root!, path.join(this.root!, filename.toString()))
        if (!relative)
          return
        if (this.watchTimer)
          clearTimeout(this.watchTimer)
        this.watchTimer = setTimeout(() => {
          this.broadcast({ type: `change`, path: relative })
        }, 50)
      })
    }
    catch {
      // Recursive watch is unavailable on some systems; the editor also polls.
    }
  }

  private broadcast(payload: unknown): void {
    const chunk = `data: ${JSON.stringify(payload)}\n\n`
    for (const client of this.clients)
      client.res.write(chunk)
  }
}
