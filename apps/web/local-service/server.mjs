import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LocalFolderBridge } from '../src/lib/local-folder/server.ts'
import {
  prepareLocalServiceConfig,
  saveLocalServiceConfig,
} from '../src/lib/local-folder/service-config.ts'

const MIME_TYPES = {
  '.css': `text/css; charset=utf-8`,
  '.gif': `image/gif`,
  '.html': `text/html; charset=utf-8`,
  '.ico': `image/x-icon`,
  '.jpeg': `image/jpeg`,
  '.jpg': `image/jpeg`,
  '.js': `text/javascript; charset=utf-8`,
  '.json': `application/json; charset=utf-8`,
  '.map': `application/json; charset=utf-8`,
  '.png': `image/png`,
  '.svg': `image/svg+xml`,
  '.txt': `text/plain; charset=utf-8`,
  '.webp': `image/webp`,
  '.woff': `font/woff`,
  '.woff2': `font/woff2`,
}

const serviceDir = path.dirname(fileURLToPath(import.meta.url))
export const defaultDistDir = path.resolve(serviceDir, `../dist-local`)

function isInside(root, target) {
  const relative = path.relative(root, target)
  return relative === `` || (!relative.startsWith(`..${path.sep}`) && relative !== `..` && !path.isAbsolute(relative))
}

function injectToken(html, token) {
  const script = `<script>window.__MD_LOCAL_FOLDER__=${JSON.stringify({ token })};</script>`
  if (html.includes(`window.__MD_LOCAL_FOLDER__`))
    return html
  if (html.includes(`</head>`))
    return html.replace(`</head>`, `${script}</head>`)
  return `${script}${html}`
}

function sendFile(res, filePath, token) {
  const ext = path.extname(filePath).toLowerCase()
  const type = MIME_TYPES[ext] || `application/octet-stream`
  if (ext === `.html`) {
    const html = injectToken(fs.readFileSync(filePath, `utf8`), token)
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': `no-store` })
    res.end(html)
    return
  }
  res.writeHead(200, { 'Content-Type': type })
  fs.createReadStream(filePath).pipe(res)
}

export function createLocalEditorServer(options = {}) {
  const distDir = path.resolve(options.distDir || defaultDistDir)
  const configPath = options.configPath
  const config = prepareLocalServiceConfig(configPath)
  const bridge = new LocalFolderBridge(undefined, config.articlesDir)
  const indexPath = path.join(distDir, `index.html`)

  if (!fs.existsSync(indexPath)) {
    throw new Error(`Built editor not found at ${indexPath}. Run the local service build first.`)
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      const handled = await bridge.handle(req, res)
      if (handled) {
        if (req.method === `POST` && (req.url || ``).includes(`/__md-local/root`) && bridge.getRoot()) {
          saveLocalServiceConfig({
            articlesDir: bridge.getRoot(),
            port: config.port,
          }, configPath)
        }
        return
      }

      const url = new URL(req.url || `/`, `http://127.0.0.1`)
      let relative = decodeURIComponent(url.pathname)
      if (relative.endsWith(`/`))
        relative += `index.html`
      const candidate = path.resolve(distDir, `.${relative}`)
      if (isInside(distDir, candidate) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        sendFile(res, candidate, bridge.token)
        return
      }

      sendFile(res, indexPath, bridge.token)
    })().catch((err) => {
      if (!res.headersSent) {
        res.statusCode = 500
        res.end(err instanceof Error ? err.message : `Local editor service failed.`)
      }
    })
  })

  return {
    server,
    bridge,
    config,
    close() {
      bridge.close()
      server.close()
    },
  }
}

export function listenLocalEditorServer(options = {}) {
  const app = createLocalEditorServer(options)
  const port = options.port ?? app.config.port
  return new Promise((resolve, reject) => {
    app.server.once(`error`, reject)
    app.server.listen(port, `127.0.0.1`, () => {
      resolve({ ...app, port })
    })
  })
}
