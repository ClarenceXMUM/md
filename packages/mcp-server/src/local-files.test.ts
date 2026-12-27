import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultHtmlOutputPath,
  getDefaultAllowedRoot,
  LocalFileError,
  MAX_MARKDOWN_BYTES,
  readMarkdownFile,
  resolveAllowedRoot,
  resolveUserPath,
  writeHtmlFile,
} from './local-files'

const tempDirs: string[] = []

async function makeTempRoot(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `md-mcp-`))
  tempDirs.push(dir)
  return fs.realpathSync(dir)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => fsp.rm(dir, { recursive: true, force: true })))
})

describe(`resolveAllowedRoot`, () => {
  it(`defaults to the repository root derived from the package location`, () => {
    const root = getDefaultAllowedRoot()
    expect(fs.existsSync(path.join(root, `packages`, `mcp-server`))).toBe(true)
    expect(fs.existsSync(path.join(root, `package.json`))).toBe(true)
  })

  it(`uses MD_MCP_ROOT when it points at an existing directory`, async () => {
    const root = await makeTempRoot()
    expect(resolveAllowedRoot(root)).toBe(root)
  })

  it(`rejects a missing configured root`, () => {
    expect(() => resolveAllowedRoot(path.join(os.tmpdir(), `md-mcp-missing-root`))).toThrow(LocalFileError)
    expect(() => resolveAllowedRoot(path.join(os.tmpdir(), `md-mcp-missing-root`))).toThrow(/does not exist/)
  })
})

describe(`resolveUserPath`, () => {
  it(`resolves relative paths against the allowed root, not process.cwd()`, async () => {
    const root = await makeTempRoot()
    expect(resolveUserPath(root, `notes/article.md`)).toBe(path.join(root, `notes`, `article.md`))
  })

  it(`rejects empty paths and paths that escape the root`, async () => {
    const root = await makeTempRoot()
    expect(() => resolveUserPath(root, `   `)).toThrow(/empty/)
    expect(() => resolveUserPath(root, `../secret.md`)).toThrow(/outside the allowed root/)
    expect(() => resolveUserPath(root, path.join(root, `..`, `secret.md`))).toThrow(/outside the allowed root/)
  })
})

describe(`readMarkdownFile`, () => {
  it(`reads a Markdown file inside the root`, async () => {
    const root = await makeTempRoot()
    await fsp.writeFile(path.join(root, `hello.md`), `# Hello\n`, `utf8`)
    await expect(readMarkdownFile(root, `hello.md`)).resolves.toEqual({
      path: path.join(root, `hello.md`),
      markdown: `# Hello\n`,
    })
  })

  it(`rejects missing files, non-Markdown files, and directories`, async () => {
    const root = await makeTempRoot()
    await fsp.mkdir(path.join(root, `docs`))
    await fsp.writeFile(path.join(root, `notes.txt`), `plain`, `utf8`)

    await expect(readMarkdownFile(root, `missing.md`)).rejects.toThrow(/not found/)
    await expect(readMarkdownFile(root, `notes.txt`)).rejects.toThrow(/Only Markdown files/)
    await expect(readMarkdownFile(root, `docs`)).rejects.toThrow(/Only Markdown files/)
  })

  it(`rejects a Markdown symlink that points outside the root`, async () => {
    const root = await makeTempRoot()
    const outside = await makeTempRoot()
    const secret = path.join(outside, `secret.md`)
    await fsp.writeFile(secret, `# secret\n`, `utf8`)
    await fsp.symlink(secret, path.join(root, `link.md`))

    await expect(readMarkdownFile(root, `link.md`)).rejects.toThrow(/outside the allowed root/)
  })

  it(`rejects Markdown files larger than the size limit`, async () => {
    const root = await makeTempRoot()
    await fsp.writeFile(path.join(root, `huge.md`), `a`.repeat(MAX_MARKDOWN_BYTES + 1), `utf8`)
    await expect(readMarkdownFile(root, `huge.md`)).rejects.toThrow(/too large/)
  })
})

describe(`writeHtmlFile`, () => {
  it(`writes a new HTML file and refuses to overwrite it`, async () => {
    const root = await makeTempRoot()
    const written = await writeHtmlFile(root, `out.html`, `<p>ok</p>`)
    expect(written).toBe(path.join(root, `out.html`))
    expect(await fsp.readFile(written, `utf8`)).toBe(`<p>ok</p>`)

    await expect(writeHtmlFile(root, `out.html`, `<p>again</p>`)).rejects.toThrow(/overwrite/)
    expect(await fsp.readFile(written, `utf8`)).toBe(`<p>ok</p>`)
  })

  it(`rejects non-HTML output, missing directories, and paths outside the root`, async () => {
    const root = await makeTempRoot()
    await expect(writeHtmlFile(root, `out.md`, `<p>no</p>`)).rejects.toThrow(/Only HTML files/)
    await expect(writeHtmlFile(root, `missing/out.html`, `<p>no</p>`)).rejects.toThrow(/does not exist/)
    await expect(writeHtmlFile(root, `../out.html`, `<p>no</p>`)).rejects.toThrow(/outside the allowed root/)
  })
})

describe(`defaultHtmlOutputPath`, () => {
  it(`replaces the Markdown extension with .html`, () => {
    expect(defaultHtmlOutputPath(`/tmp/article.md`)).toBe(`/tmp/article.html`)
    expect(defaultHtmlOutputPath(`/tmp/article.markdown`)).toBe(`/tmp/article.html`)
  })
})
