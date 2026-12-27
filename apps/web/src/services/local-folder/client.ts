export interface LocalFolderStatus {
  enabled: boolean
  root: string | null
  name: string | null
}

export interface LocalFolderFile {
  path: string
  content: string
  hash: string
}

export interface LocalFolderTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: LocalFolderTreeNode[]
}

function getBridgeConfig(): { token: string } | null {
  if (typeof window === `undefined`)
    return null
  return window.__MD_LOCAL_FOLDER__ ?? null
}

function endpoint(pathname: string): string {
  const base = import.meta.env.BASE_URL || `/`
  return `${base.replace(/\/?$/, `/`)}__md-local/${pathname.replace(/^\//, ``)}`
}

async function bridgeFetch(pathname: string, init: RequestInit = {}): Promise<Response> {
  const config = getBridgeConfig()
  if (!config)
    throw new Error(`Local folder bridge is not available.`)

  const headers = new Headers(init.headers)
  headers.set(`X-Md-Local-Token`, config.token)
  if (init.body && !headers.has(`Content-Type`))
    headers.set(`Content-Type`, `application/json`)

  return fetch(endpoint(pathname), { ...init, headers })
}

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json() as T & { error?: string }
  if (!response.ok)
    throw new Error(data.error || `Local folder request failed (${response.status}).`)
  return data
}

export function isLocalFolderBridgeAvailable(): boolean {
  return Boolean(getBridgeConfig()?.token)
}

export async function fetchLocalFolderStatus(): Promise<LocalFolderStatus> {
  return readJson(await bridgeFetch(`status`))
}

export async function setLocalFolderRoot(folderPath: string): Promise<{ root: string, name: string }> {
  return readJson(await bridgeFetch(`root`, {
    method: `POST`,
    body: JSON.stringify({ path: folderPath }),
  }))
}

export async function fetchLocalFolderTree(): Promise<LocalFolderTreeNode> {
  const data = await readJson<{ tree: LocalFolderTreeNode }>(await bridgeFetch(`files`))
  return data.tree
}

export async function readLocalFolderFile(filePath: string): Promise<LocalFolderFile> {
  return readJson(await bridgeFetch(`file?path=${encodeURIComponent(filePath)}`))
}

export async function writeLocalFolderFile(
  filePath: string,
  content: string,
  baseHash: string,
): Promise<LocalFolderFile & { conflict: boolean }> {
  const response = await bridgeFetch(`file`, {
    method: `PUT`,
    body: JSON.stringify({ path: filePath, content, baseHash }),
  })
  const data = await response.json() as LocalFolderFile & { conflict?: boolean, error?: string }
  if (response.status === 409)
    return { path: filePath, content: data.content, hash: data.hash, conflict: true }
  if (!response.ok)
    throw new Error(data.error || `Failed to save ${filePath}.`)
  return { ...data, conflict: false }
}

export async function createLocalFolderFile(filePath: string, content: string): Promise<LocalFolderFile> {
  return readJson(await bridgeFetch(`file`, {
    method: `POST`,
    body: JSON.stringify({ path: filePath, content }),
  }))
}

export function subscribeLocalFolderEvents(onEvent: (event: { type: string, path?: string }) => void): () => void {
  const config = getBridgeConfig()
  if (!config)
    return () => {}

  const controller = new AbortController()
  void (async () => {
    try {
      const response = await bridgeFetch(`events`, { signal: controller.signal })
      if (!response.ok || !response.body)
        return
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ``
      while (true) {
        const { done, value } = await reader.read()
        if (done)
          break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split(`\n\n`)
        buffer = parts.pop() ?? ``
        for (const part of parts) {
          const line = part.split(`\n`).find(item => item.startsWith(`data: `))
          if (!line)
            continue
          onEvent(JSON.parse(line.slice(6)) as { type: string, path?: string })
        }
      }
    }
    catch (err) {
      if ((err as Error).name !== `AbortError`)
        console.error(`Local folder watch failed`, err)
    }
  })()

  return () => controller.abort()
}
