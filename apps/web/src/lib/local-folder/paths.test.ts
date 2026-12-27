import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  LocalFolderError,
  resolveExistingRoot,
  resolveMarkdownFile,
  toRelativeMarkdownPath,
} from './paths'

const tempDirs: string[] = []

async function makeTempRoot(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `md-local-folder-`))
  tempDirs.push(dir)
  return fs.realpathSync(dir)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => fsp.rm(dir, { recursive: true, force: true })))
})

describe(`resolveExistingRoot`, () => {
  it(`returns the real path of an existing folder`, async () => {
    const root = await makeTempRoot()
    expect(resolveExistingRoot(root)).toBe(root)
  })

  it(`rejects a missing folder`, () => {
    expect(() => resolveExistingRoot(path.join(os.tmpdir(), `md-missing-folder`))).toThrow(LocalFolderError)
  })
})

describe(`resolveMarkdownFile`, () => {
  it(`resolves a relative Markdown path inside the root`, async () => {
    const root = await makeTempRoot()
    expect(resolveMarkdownFile(root, `notes/hello.md`)).toBe(path.join(root, `notes`, `hello.md`))
  })

  it(`rejects parent-directory escapes, non-Markdown files, and empty paths`, async () => {
    const root = await makeTempRoot()
    expect(() => resolveMarkdownFile(root, `../secret.md`)).toThrow(/invalid|outside/)
    expect(() => resolveMarkdownFile(root, `notes.txt`)).toThrow(/Markdown/)
    expect(() => resolveMarkdownFile(root, `   `)).toThrow(/empty/)
  })
})

describe(`toRelativeMarkdownPath`, () => {
  it(`returns a posix relative path for Markdown files inside the root`, async () => {
    const root = await makeTempRoot()
    expect(toRelativeMarkdownPath(root, path.join(root, `notes`, `a.md`))).toBe(`notes/a.md`)
    expect(toRelativeMarkdownPath(root, path.join(root, `notes`, `a.txt`))).toBeNull()
  })
})
