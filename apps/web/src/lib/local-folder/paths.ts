import fs from 'node:fs'
import path from 'node:path'

export class LocalFolderError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = `LocalFolderError`
    this.status = status
  }
}

const MARKDOWN_EXTENSIONS = new Set([`.md`, `.markdown`])
const SKIP_DIRECTORIES = new Set([`.git`, `node_modules`, `.hg`, `.svn`])

export function isMarkdownFilename(name: string): boolean {
  return MARKDOWN_EXTENSIONS.has(path.extname(name).toLowerCase())
}

export function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative === ``
    || (!relative.startsWith(`..${path.sep}`) && relative !== `..` && !path.isAbsolute(relative))
}

export function resolveExistingRoot(rootPath: string): string {
  const trimmed = rootPath.trim()
  if (!trimmed)
    throw new LocalFolderError(`Folder path is empty.`)

  const resolved = path.resolve(trimmed)
  let stats: fs.Stats
  try {
    stats = fs.statSync(resolved)
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `ENOENT`)
      throw new LocalFolderError(`Folder does not exist: ${resolved}`, 404)
    throw new LocalFolderError(`Cannot access folder: ${resolved}`)
  }

  if (!stats.isDirectory())
    throw new LocalFolderError(`Path is not a folder: ${resolved}`)

  return fs.realpathSync(resolved)
}

export function resolveMarkdownFile(root: string, relativePath: string): string {
  if (typeof relativePath !== `string` || relativePath.trim() === ``)
    throw new LocalFolderError(`File path is empty.`)
  if (relativePath.includes(`\0`))
    throw new LocalFolderError(`File path is invalid.`)

  const normalized = relativePath.replace(/\\/g, `/`).replace(/^\/+/, ``)
  if (normalized.split(`/`).some(part => part === `..` || part === ``))
    throw new LocalFolderError(`File path is invalid: ${relativePath}`)

  if (!isMarkdownFilename(normalized))
    throw new LocalFolderError(`Only Markdown files can be opened (.md or .markdown).`)

  const resolved = path.resolve(root, normalized)
  if (!isInsideRoot(root, resolved))
    throw new LocalFolderError(`Path is outside the chosen folder: ${relativePath}`, 403)

  return resolved
}

export function toRelativeMarkdownPath(root: string, absolutePath: string): string | null {
  if (!isInsideRoot(root, absolutePath) || !isMarkdownFilename(absolutePath))
    return null
  return path.relative(root, absolutePath).split(path.sep).join(`/`)
}

export function shouldSkipDirectory(name: string): boolean {
  return name.startsWith(`.`) || SKIP_DIRECTORIES.has(name)
}
