import { describe, expect, it } from 'vitest'
import { decideDiskSync } from './conflict'

describe(`decideDiskSync`, () => {
  it(`ignores a disk write that matches the editor or the last synced copy`, () => {
    expect(decideDiskSync({
      diskContent: `# A`,
      editorContent: `# A`,
      syncedContent: `# A`,
    })).toBe(`ignore`)

    expect(decideDiskSync({
      diskContent: `# A saved`,
      editorContent: `# A saved`,
      syncedContent: `# A`,
    })).toBe(`ignore`)
  })

  it(`reloads when the editor is clean and the disk changed`, () => {
    expect(decideDiskSync({
      diskContent: `# From Codex`,
      editorContent: `# A`,
      syncedContent: `# A`,
    })).toBe(`reload`)
  })

  it(`reports a conflict when both the editor and the disk changed`, () => {
    expect(decideDiskSync({
      diskContent: `# From Codex`,
      editorContent: `# Unsaved editor text`,
      syncedContent: `# A`,
    })).toBe(`conflict`)
  })
})
