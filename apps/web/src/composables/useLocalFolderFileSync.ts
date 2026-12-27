import { decideDiskSync } from '@/lib/local-folder/conflict'
import { subscribeLocalFolderEvents } from '@/services/local-folder/client'
import { useEditorStore } from '@/stores/editor'
import { useLocalFolderStore } from '@/stores/localFolder'
import { usePostStore } from '@/stores/post'

interface FileBinding {
  filePath: string
  postId: string
  syncedContent: string
  syncedHash: string
}

const SYNC_DELAY = 800
const POLL_DELAY = 1500

let sharedSync: ReturnType<typeof createLocalFolderFileSync> | null = null

function createLocalFolderFileSync() {
  const postStore = usePostStore()
  const folderStore = useLocalFolderStore()
  const editorStore = useEditorStore()

  const currentFilePath = ref<string | null>(null)
  const boundPostId = ref<string | null>(null)

  let binding: FileBinding | null = null
  let syncTimeoutId: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let writing: Promise<void> | null = null
  let applyingRemote = false
  let stopEvents: (() => void) | null = null

  function currentEditorContent(target: FileBinding): string | undefined {
    if (postStore.currentPostId === target.postId) {
      // Read CodeMirror directly: the post store can lag behind keystrokes,
      // and treating that lag as "clean" would reload over unsaved text.
      const live = editorStore.getContent()
      if (editorStore.editor)
        return live
      editorStore.flushContentToPostStore()
    }
    return postStore.getPostById(target.postId)?.content
  }

  function write(target: FileBinding, content: string): Promise<void> {
    const run = async () => {
      if (folderStore.conflict)
        return
      if (content === target.syncedContent)
        return

      try {
        const result = await folderStore.writeFile(target.filePath, content, target.syncedHash)
        if (result.conflict) {
          folderStore.conflict = {
            path: target.filePath,
            diskContent: result.content,
            diskHash: result.hash,
          }
          return
        }
        target.syncedContent = content
        target.syncedHash = result.hash
        folderStore.currentHash = result.hash
        folderStore.conflict = null
      }
      catch (error) {
        console.error(`Failed to save local Markdown file`, error)
      }
    }

    const next = writing ? writing.then(run) : run()
    writing = next
    void next.then(() => {
      if (writing === next)
        writing = null
    })
    return next
  }

  function clearSyncTimer() {
    if (syncTimeoutId) {
      clearTimeout(syncTimeoutId)
      syncTimeoutId = null
    }
  }

  function flushFileSync(): Promise<void> {
    clearSyncTimer()
    const target = binding
    if (!target)
      return writing ?? Promise.resolve()

    const content = currentEditorContent(target)
    if (content == null)
      return writing ?? Promise.resolve()
    return write(target, content)
  }

  function scheduleSync() {
    if (applyingRemote)
      return
    clearSyncTimer()
    syncTimeoutId = setTimeout(() => {
      void flushFileSync()
    }, SYNC_DELAY)
  }

  async function applyDiskChange(filePath: string) {
    const target = binding
    if (!target || target.filePath !== filePath)
      return

    // Our own save also triggers the watcher. Wait for that write so the
    // disk copy is not mistaken for an external edit.
    if (writing)
      await writing

    const disk = await folderStore.readFile(filePath)
    const editorContent = currentEditorContent(target) ?? target.syncedContent
    const decision = decideDiskSync({
      diskContent: disk.content,
      editorContent,
      syncedContent: target.syncedContent,
    })

    if (decision === `ignore`) {
      target.syncedHash = disk.hash
      folderStore.currentHash = disk.hash
      if (editorContent !== target.syncedContent)
        scheduleSync()
      return
    }

    if (decision === `reload`) {
      // Re-check live text in case the user typed while the file was being read.
      const latest = currentEditorContent(target) ?? editorContent
      if (latest !== target.syncedContent && latest !== disk.content) {
        folderStore.conflict = {
          path: filePath,
          diskContent: disk.content,
          diskHash: disk.hash,
        }
        return
      }
      applyingRemote = true
      target.syncedContent = disk.content
      target.syncedHash = disk.hash
      folderStore.currentHash = disk.hash
      folderStore.conflict = null
      postStore.updatePostContent(target.postId, disk.content)
      applyingRemote = false
      return
    }

    folderStore.conflict = {
      path: filePath,
      diskContent: disk.content,
      diskHash: disk.hash,
    }
  }

  async function reloadFromDisk() {
    const target = binding
    const pending = folderStore.conflict
    if (!target || !pending)
      return
    applyingRemote = true
    target.syncedContent = pending.diskContent
    target.syncedHash = pending.diskHash
    folderStore.currentHash = pending.diskHash
    folderStore.conflict = null
    postStore.updatePostContent(target.postId, pending.diskContent)
    applyingRemote = false
  }

  async function keepEditorAndOverwrite() {
    const target = binding
    if (!target)
      return
    const content = currentEditorContent(target)
    if (content == null)
      return
    // Drop the stale base hash so the next write replaces the disk copy.
    if (folderStore.conflict)
      target.syncedHash = folderStore.conflict.diskHash
    folderStore.conflict = null
    target.syncedContent = ``
    await write(target, content)
  }

  function setCurrentFilePath(filePath: string | null, hash = ``, content = ``): Promise<void> {
    const flushed = flushFileSync()
    const post = filePath ? postStore.currentPost : undefined
    if (filePath && post) {
      binding = {
        filePath,
        postId: post.id,
        syncedContent: content || post.content,
        syncedHash: hash,
      }
      boundPostId.value = post.id
      folderStore.currentHash = hash
      folderStore.selectedFilePath = filePath
      folderStore.conflict = null
    }
    else {
      binding = null
      boundPostId.value = null
      folderStore.selectedFilePath = ``
      folderStore.conflict = null
    }
    currentFilePath.value = filePath
    return flushed
  }

  function startWatching() {
    stopWatching()
    stopEvents = subscribeLocalFolderEvents((event) => {
      if (event.type === `change` && event.path)
        void applyDiskChange(event.path)
      if (event.type === `root`)
        void folderStore.refreshTree()
    })
    pollTimer = setInterval(() => {
      if (binding)
        void applyDiskChange(binding.filePath)
      if (folderStore.isOpen)
        void folderStore.refreshTree()
    }, POLL_DELAY)
  }

  function stopWatching() {
    stopEvents?.()
    stopEvents = null
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  watch(
    () => boundPostId.value ? postStore.getPostById(boundPostId.value)?.content : undefined,
    (content) => {
      if (content != null)
        scheduleSync()
    },
  )

  return {
    currentFilePath,
    setCurrentFilePath,
    flushFileSync,
    startWatching,
    stopWatching,
    reloadFromDisk,
    keepEditorAndOverwrite,
  }
}

/** Shared so the folder panel and the conflict banner operate on the same open file. */
export function useLocalFolderFileSync() {
  if (!sharedSync)
    sharedSync = createLocalFolderFileSync()
  return sharedSync
}
