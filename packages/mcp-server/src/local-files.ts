import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'

/** Markdown sources larger than this are rejected to keep a single render bounded. */
export const MAX_MARKDOWN_BYTES = 2 * 1024 * 1024

const MARKDOWN_EXTENSIONS = new Set([`.md`, `.markdown`])
const HTML_EXTENSIONS = new Set([`.html`, `.htm`])

export class LocalFileError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = `LocalFileError`
  }
}

function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative === ``
    || (!relative.startsWith(`..${path.sep}`) && relative !== `..` && !path.isAbsolute(relative))
}

function extensionOf(filePath: string): string {
  return path.extname(filePath).toLowerCase()
}

function assertSafeUserPath(userPath: string): void {
  if (typeof userPath !== `string` || userPath.trim() === ``)
    throw new LocalFileError(`Path is empty. Provide a file path inside the allowed root directory.`)

  if (userPath.includes(`\0`))
    throw new LocalFileError(`Path is invalid because it contains a null byte.`)
}

/**
 * Default sandbox is the monorepo root, not process.cwd().
 * Documented MCP client configs set cwd to packages/mcp-server, so resolving
 * relative paths against cwd would make repo-relative paths fail.
 */
export function getDefaultAllowedRoot(packageSrcDir = import.meta.dirname): string {
  return path.resolve(packageSrcDir, `../../..`)
}

export function resolveAllowedRoot(
  configuredRoot = process.env.MD_MCP_ROOT,
  fallbackRoot = getDefaultAllowedRoot(),
): string {
  const candidate = configuredRoot?.trim() ? configuredRoot.trim() : fallbackRoot
  const resolved = path.resolve(candidate)

  let stats: fs.Stats
  try {
    stats = fs.statSync(resolved)
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `ENOENT`) {
      throw new LocalFileError(
        `Allowed root directory does not exist: ${resolved}. `
        + `Set MD_MCP_ROOT to an existing directory.`,
      )
    }
    throw new LocalFileError(`Cannot access allowed root directory: ${resolved}.`, { cause: err })
  }

  if (!stats.isDirectory()) {
    throw new LocalFileError(
      `Allowed root path is not a directory: ${resolved}. Set MD_MCP_ROOT to a directory.`,
    )
  }

  return fs.realpathSync(resolved)
}

export function resolveUserPath(root: string, userPath: string): string {
  assertSafeUserPath(userPath)
  const resolved = path.resolve(root, userPath)
  if (!isInsideRoot(root, resolved)) {
    throw new LocalFileError(
      `Path is outside the allowed root directory (${root}): ${userPath}`,
    )
  }
  return resolved
}

async function realpathInsideRoot(root: string, targetPath: string, userPath: string): Promise<string> {
  let real: string
  try {
    real = await fsp.realpath(targetPath)
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `ENOENT`)
      throw new LocalFileError(`Path does not exist: ${userPath}`)
    throw new LocalFileError(`Cannot resolve path: ${userPath}`, { cause: err })
  }

  if (!isInsideRoot(root, real)) {
    throw new LocalFileError(
      `Path is outside the allowed root directory (${root}): ${userPath}`,
    )
  }
  return real
}

export function defaultHtmlOutputPath(markdownPath: string): string {
  const ext = path.extname(markdownPath)
  return `${markdownPath.slice(0, markdownPath.length - ext.length)}.html`
}

export async function readMarkdownFile(root: string, userPath: string): Promise<{ path: string, markdown: string }> {
  const resolved = resolveUserPath(root, userPath)

  if (!MARKDOWN_EXTENSIONS.has(extensionOf(resolved))) {
    throw new LocalFileError(
      `Only Markdown files can be read (.md or .markdown). Received: ${userPath}`,
    )
  }

  let stats: fs.Stats
  try {
    stats = await fsp.lstat(resolved)
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `ENOENT`)
      throw new LocalFileError(`Markdown file not found: ${userPath}`)
    throw new LocalFileError(`Cannot read Markdown file: ${userPath}`, { cause: err })
  }

  if (stats.isDirectory())
    throw new LocalFileError(`Markdown path is a directory, not a file: ${userPath}`)

  const real = await realpathInsideRoot(root, resolved, userPath)

  if (!MARKDOWN_EXTENSIONS.has(extensionOf(real))) {
    throw new LocalFileError(
      `Only Markdown files can be read (.md or .markdown). Resolved path: ${real}`,
    )
  }

  const realStats = await fsp.stat(real)
  if (!realStats.isFile())
    throw new LocalFileError(`Markdown path is not a regular file: ${userPath}`)

  if (realStats.size > MAX_MARKDOWN_BYTES) {
    throw new LocalFileError(
      `Markdown file is too large (${realStats.size} bytes). Maximum is ${MAX_MARKDOWN_BYTES} bytes: ${userPath}`,
    )
  }

  const markdown = await fsp.readFile(real, `utf8`)
  return { path: real, markdown }
}

export async function writeHtmlFile(root: string, userPath: string, html: string): Promise<string> {
  const resolved = resolveUserPath(root, userPath)

  if (!HTML_EXTENSIONS.has(extensionOf(resolved))) {
    throw new LocalFileError(
      `Only HTML files can be written (.html or .htm). Received: ${userPath}`,
    )
  }

  const parent = path.dirname(resolved)
  let parentStats: fs.Stats
  try {
    parentStats = await fsp.lstat(parent)
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `ENOENT`) {
      throw new LocalFileError(
        `Output directory does not exist: ${path.relative(root, parent) || `.`}. `
        + `Create the directory first, then retry.`,
      )
    }
    throw new LocalFileError(`Cannot access output directory for: ${userPath}`, { cause: err })
  }

  if (!parentStats.isDirectory() && !parentStats.isSymbolicLink())
    throw new LocalFileError(`Output parent path is not a directory: ${userPath}`)

  const realParent = await realpathInsideRoot(root, parent, userPath)
  const realOutput = path.join(realParent, path.basename(resolved))

  if (!isInsideRoot(root, realOutput)) {
    throw new LocalFileError(
      `Path is outside the allowed root directory (${root}): ${userPath}`,
    )
  }

  try {
    const existing = await fsp.lstat(realOutput)
    if (existing.isDirectory())
      throw new LocalFileError(`Output path is a directory, not a file: ${userPath}`)
    throw new LocalFileError(
      `Refusing to overwrite existing file: ${userPath}. Choose a different output path.`,
    )
  }
  catch (err) {
    if (err instanceof LocalFileError)
      throw err
    const code = (err as NodeJS.ErrnoException).code
    if (code !== `ENOENT`)
      throw new LocalFileError(`Cannot write HTML file: ${userPath}`, { cause: err })
  }

  try {
    // 'wx' fails if the file appeared after the existence check.
    await fsp.writeFile(realOutput, html, { encoding: `utf8`, flag: `wx` })
  }
  catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === `EEXIST`) {
      throw new LocalFileError(
        `Refusing to overwrite existing file: ${userPath}. Choose a different output path.`,
      )
    }
    throw new LocalFileError(`Cannot write HTML file: ${userPath}`, { cause: err })
  }

  return realOutput
}
