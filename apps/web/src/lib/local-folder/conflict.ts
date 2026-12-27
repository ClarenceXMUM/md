export type DiskSyncDecision = `ignore` | `reload` | `conflict`

/**
 * Decide how to react when the file on disk no longer matches the last synced copy.
 * Unsaved editor text is kept; a clean editor reloads the disk version.
 */
export function decideDiskSync(options: {
  diskContent: string
  editorContent: string
  syncedContent: string
}): DiskSyncDecision {
  const { diskContent, editorContent, syncedContent } = options
  if (diskContent === editorContent || diskContent === syncedContent)
    return `ignore`
  if (editorContent === syncedContent)
    return `reload`
  return `conflict`
}
