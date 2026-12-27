import type { Plugin } from 'vite'
import process from 'node:process'
import { LocalFolderBridge } from '../src/lib/local-folder/server.ts'

/**
 * Dev-only file bridge so the editor can share a local Markdown folder with
 * tools such as Codex. The production/hosted build never loads this plugin.
 */
export function localFolderPlugin(): Plugin {
  const bridge = new LocalFolderBridge(undefined, process.env.MD_LOCAL_DIR)

  return {
    name: `md-local-folder`,
    apply: `serve`,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void bridge.handle(req, res).then((handled) => {
          if (!handled)
            next()
        }).catch(next)
      })
      server.httpServer?.once(`close`, () => {
        bridge.close()
      })
    },
    transformIndexHtml() {
      return [
        {
          tag: `script`,
          children: `window.__MD_LOCAL_FOLDER__=${JSON.stringify({ token: bridge.token })};`,
          injectTo: `head`,
        },
      ]
    },
  }
}
