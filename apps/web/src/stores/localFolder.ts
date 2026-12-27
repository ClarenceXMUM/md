import type { LocalFolderTreeNode } from '@/services/local-folder/client'
import { t } from '@/i18n/translate'
import {
  createLocalFolderFile,
  fetchLocalFolderStatus,
  fetchLocalFolderTree,
  isLocalFolderBridgeAvailable,
  readLocalFolderFile,
  setLocalFolderRoot,
  writeLocalFolderFile,
} from '@/services/local-folder/client'

export interface LocalFolderConflict {
  path: string
  diskContent: string
  diskHash: string
}

export const useLocalFolderStore = defineStore(`localFolder`, () => {
  const available = ref(false)
  const root = ref<string | null>(null)
  const name = ref<string | null>(null)
  const fileTree = ref<LocalFolderTreeNode[]>([])
  const selectedFilePath = ref(``)
  const currentHash = ref(``)
  const isLoading = ref(false)
  const loadError = ref(``)
  const conflict = ref<LocalFolderConflict | null>(null)

  const isOpen = computed(() => Boolean(root.value))

  async function detect(): Promise<boolean> {
    if (!isLocalFolderBridgeAvailable()) {
      available.value = false
      return false
    }

    try {
      const status = await fetchLocalFolderStatus()
      available.value = status.enabled
      root.value = status.root
      name.value = status.name
      if (status.root)
        await refreshTree()
      return status.enabled
    }
    catch {
      available.value = false
      return false
    }
  }

  async function openFolder(folderPath: string): Promise<void> {
    isLoading.value = true
    loadError.value = ``
    try {
      const opened = await setLocalFolderRoot(folderPath)
      root.value = opened.root
      name.value = opened.name
      selectedFilePath.value = ``
      conflict.value = null
      await refreshTree()
      toast.success(t('store.folder.opened', { name: opened.name }))
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      loadError.value = message
      toast.error(t('store.folder.openFailed', { message }))
      throw error
    }
    finally {
      isLoading.value = false
    }
  }

  async function refreshTree(): Promise<void> {
    if (!root.value)
      return
    const tree = await fetchLocalFolderTree()
    fileTree.value = [tree]
  }

  async function readFile(filePath: string) {
    return readLocalFolderFile(filePath)
  }

  async function writeFile(filePath: string, content: string, baseHash: string) {
    return writeLocalFolderFile(filePath, content, baseHash)
  }

  async function createFile(filePath: string, content: string) {
    const created = await createLocalFolderFile(filePath, content)
    await refreshTree()
    return created
  }

  function closeFolder() {
    root.value = null
    name.value = null
    fileTree.value = []
    selectedFilePath.value = ``
    currentHash.value = ``
    conflict.value = null
  }

  return {
    available,
    root,
    name,
    fileTree,
    selectedFilePath,
    currentHash,
    isLoading,
    loadError,
    conflict,
    isOpen,
    detect,
    openFolder,
    refreshTree,
    readFile,
    writeFile,
    createFile,
    closeFolder,
  }
})
