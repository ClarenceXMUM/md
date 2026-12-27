<script setup lang="ts">
import {
  FilePlus,
  FolderClosed,
  FolderOpen,
  FolderPlus,
  FolderTree as FolderTreeIcon,
  Loader2,
  RefreshCw,
  X,
} from '@lucide/vue'
import { useFolderFileSync } from '@/composables/useFolderFileSync'
import { useLocalFolderFileSync } from '@/composables/useLocalFolderFileSync'
import { useFolderSourceStore } from '@/stores/folderSource'
import { useLocalFolderStore } from '@/stores/localFolder'
import { usePostStore } from '@/stores/post'
import { useUIStore } from '@/stores/ui'
import FolderTree from './FolderTree.vue'

const { t } = useI18n()
const folderSourceStore = useFolderSourceStore()
const localFolderStore = useLocalFolderStore()
const postStore = usePostStore()
const uiStore = useUIStore()
const fsSync = useFolderFileSync()
const localSync = useLocalFolderFileSync()

const { isMobile, isOpenFolderPanel } = storeToRefs(uiStore)
const { available: localBridgeAvailable, isOpen: localFolderOpen } = storeToRefs(localFolderStore)

const enableAnimation = ref(false)
const folderPathInput = ref(``)

watch(isOpenFolderPanel, () => {
  if (isMobile.value) {
    enableAnimation.value = true
  }
})

watch(isMobile, () => {
  enableAnimation.value = false
})

const {
  currentFolderHandle,
  fileTree,
  selectedFilePath,
  isLoading,
  loadError,
  isFileSystemAPISupported,
} = storeToRefs(folderSourceStore)

const {
  fileTree: localFileTree,
  selectedFilePath: localSelectedFilePath,
  isLoading: localLoading,
  loadError: localLoadError,
  name: localFolderName,
  root: localFolderRoot,
} = storeToRefs(localFolderStore)

const expandedPaths = ref<Set<string>>(new Set())
const usingLocalBridge = computed(() => localBridgeAvailable.value)
const activeTree = computed(() => usingLocalBridge.value ? localFileTree.value : fileTree.value)
const activeSelectedPath = computed(() => usingLocalBridge.value ? localSelectedFilePath.value : selectedFilePath.value)
const activeLoading = computed(() => usingLocalBridge.value ? localLoading.value : isLoading.value)
const activeError = computed(() => usingLocalBridge.value ? localLoadError.value : loadError.value)
const folderIsOpen = computed(() => usingLocalBridge.value ? localFolderOpen.value : Boolean(currentFolderHandle.value))

onMounted(async () => {
  await localFolderStore.detect()
  if (localFolderStore.root)
    folderPathInput.value = localFolderStore.root
  if (localFolderStore.isOpen) {
    localSync.startWatching()
    if (localFileTree.value[0])
      expandedPaths.value.add(localFileTree.value[0].path)
  }
})

onBeforeUnmount(() => {
  void localSync.flushFileSync()
})

function handleToggleExpand(path: string) {
  if (expandedPaths.value.has(path)) {
    expandedPaths.value.delete(path)
  }
  else {
    expandedPaths.value.add(path)
  }

  expandedPaths.value = new Set(expandedPaths.value)
}

async function handleSelectFolder() {
  if (usingLocalBridge.value) {
    await localFolderStore.openFolder(folderPathInput.value)
    localSync.startWatching()
    await nextTick()
    if (localFileTree.value[0])
      expandedPaths.value.add(localFileTree.value[0].path)
    return
  }

  await folderSourceStore.selectFolder()
  await nextTick()

  if (fileTree.value.length > 0) {
    expandedPaths.value.add(fileTree.value[0].path)
  }
}

async function handleRefreshFolder() {
  if (usingLocalBridge.value) {
    await localFolderStore.refreshTree()
    return
  }
  if (currentFolderHandle.value) {
    await folderSourceStore.loadFileTree(currentFolderHandle.value.handle)
  }
}

async function handleCloseFolder() {
  if (usingLocalBridge.value) {
    await localSync.setCurrentFilePath(null)
    localSync.stopWatching()
    localFolderStore.closeFolder()
    expandedPaths.value.clear()
    return
  }

  // Unbind first: a pending edit can only be written while the folder handle is still held.
  await fsSync.setCurrentFilePath(null)
  folderSourceStore.closeFolder()
  expandedPaths.value.clear()
}

async function handleOpenFile(node: { name: string, path: string, type: string }) {
  try {
    if (usingLocalBridge.value) {
      const file = await localFolderStore.readFile(node.path)
      const title = node.name.replace(/\.(?:md|markdown)$/i, ``)
      void localSync.flushFileSync()
      postStore.addPost(title)
      postStore.updatePostContent(postStore.currentPostId, file.content)
      void localSync.setCurrentFilePath(file.path, file.hash, file.content)
      toast.success(t('folder.fileLoaded', { name: node.name }))
      return
    }

    const content = await folderSourceStore.readFile(node.path)
    const title = node.name.replace(/\.md$/i, ``)

    // Before addPost: text still in the editor belongs to the post that is current now.
    void fsSync.flushFileSync()
    postStore.addPost(title)
    postStore.updatePostContent(postStore.currentPostId, content)

    void fsSync.setCurrentFilePath(node.path)

    toast.success(t('folder.fileLoaded', { name: node.name }))
  }
  catch (error) {
    console.error(t('folder.openFileFailed'), error)
  }
}

async function handleCreateFile() {
  if (!usingLocalBridge.value || !localFolderStore.isOpen)
    return

  const existing = new Set<string>()
  const collect = (nodes: typeof localFileTree.value) => {
    for (const node of nodes) {
      if (node.type === `file`)
        existing.add(node.path)
      if (node.children)
        collect(node.children)
    }
  }
  collect(localFileTree.value)

  let index = 1
  let filePath = `untitled.md`
  while (existing.has(filePath)) {
    index += 1
    filePath = `untitled-${index}.md`
  }

  const title = filePath.replace(/\.md$/i, ``)
  const content = `# ${title}\n`
  const created = await localFolderStore.createFile(filePath, content)
  postStore.addPost(title)
  postStore.updatePostContent(postStore.currentPostId, created.content)
  void localSync.setCurrentFilePath(created.path, created.hash, created.content)
  toast.success(t('folder.fileCreated', { name: filePath }))
}
</script>

<template>
  <Transition name="fade">
    <div
      v-if="isMobile && isOpenFolderPanel"
      class="mobile-scrim"
      @click="isOpenFolderPanel = false"
    />
  </Transition>

  <div
    class="folder-source-panel h-full flex flex-col"
    :class="{
      'fixed top-0 left-0 z-[var(--z-mobile-drawer)] w-full bg-background border-r border-border shadow-xl': isMobile,
      'animate-slider': isMobile && enableAnimation,
    }"
    :style="isMobile ? { transform: isOpenFolderPanel ? 'translateX(0)' : 'translateX(-100%)' } : undefined"
  >
    <div
      class="panel-header sticky top-0 z-10 shrink-0 border-b border-border bg-background"
      :class="isMobile ? 'pt-[env(safe-area-inset-top,0px)]' : ''"
    >
      <div class="flex h-10 items-center justify-between px-3">
        <h3 class="flex min-w-0 items-center gap-2 truncate text-sm font-semibold">
          <FolderTreeIcon class="h-4 w-4 shrink-0" />
          {{ t('folder.title') }}
        </h3>
        <div class="flex items-center gap-0.5">
          <Button
            v-if="folderIsOpen"
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            :title="t('folder.closeFolder')"
            :aria-label="t('folder.closeFolder')"
            @click="handleCloseFolder"
          >
            <FolderClosed class="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-7 p-0"
            :title="t('folder.closePanel')"
            :aria-label="t('folder.closePanel')"
            @click="isOpenFolderPanel = false"
          >
            <X class="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div v-if="usingLocalBridge" class="space-y-2 px-3 pb-2">
        <input
          v-model="folderPathInput"
          class="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
          :placeholder="t('folder.pathPlaceholder')"
          :aria-label="t('folder.pathPlaceholder')"
        >
        <div class="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            class="h-8 flex-1 text-xs"
            :disabled="activeLoading || !folderPathInput.trim()"
            @click="handleSelectFolder"
          >
            <FolderPlus v-if="!activeLoading" class="mr-1 h-3 w-3" />
            <Loader2 v-else class="mr-1 h-3 w-3 animate-spin" />
            {{ t('folder.openFolder') }}
          </Button>
          <Button
            v-if="folderIsOpen"
            variant="outline"
            size="sm"
            class="h-8 text-xs"
            :disabled="activeLoading"
            :aria-label="t('folder.newArticle')"
            :title="t('folder.newArticle')"
            @click="handleCreateFile"
          >
            <FilePlus class="h-3 w-3" />
          </Button>
          <Button
            v-if="folderIsOpen"
            variant="outline"
            size="sm"
            class="h-8 text-xs"
            :disabled="activeLoading"
            :aria-label="t('common.refresh')"
            :title="t('common.refresh')"
            :aria-busy="activeLoading"
            @click="handleRefreshFolder"
          >
            <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': activeLoading }" />
          </Button>
        </div>
      </div>

      <div v-else class="flex gap-1 px-3 pb-2">
        <Button
          variant="outline"
          size="sm"
          class="h-8 flex-1 text-xs"
          :disabled="activeLoading || !isFileSystemAPISupported"
          @click="handleSelectFolder"
        >
          <FolderPlus v-if="!activeLoading" class="mr-1 h-3 w-3" />
          <Loader2 v-else class="mr-1 h-3 w-3 animate-spin" />
          {{ t('folder.openFolder') }}
        </Button>

        <Button
          v-if="currentFolderHandle"
          variant="outline"
          size="sm"
          class="h-8 text-xs"
          :disabled="activeLoading"
          :aria-label="t('common.refresh')"
          :title="t('common.refresh')"
          :aria-busy="activeLoading"
          @click="handleRefreshFolder"
        >
          <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': activeLoading }" />
        </Button>
      </div>
    </div>

    <div class="panel-content flex-1 overflow-y-auto p-2">
      <div
        v-if="!usingLocalBridge && !isFileSystemAPISupported"
        class="flex flex-col items-center justify-center h-full text-center p-4 text-muted-foreground"
      >
        <FolderClosed class="h-12 w-12 mb-2 opacity-50" />
        <p class="text-sm">
          {{ t('folder.browserUnsupported') }}
        </p>
        <p class="text-xs mt-1">
          {{ t('folder.browserHint') }}
        </p>
      </div>

      <div
        v-else-if="activeLoading"
        class="flex flex-col items-center justify-center h-full"
      >
        <Loader2 class="h-8 w-8 animate-spin text-primary" />
        <p class="text-sm text-muted-foreground mt-2">
          {{ t('common.loading') }}
        </p>
      </div>

      <div
        v-else-if="activeError"
        class="flex flex-col items-center justify-center h-full text-center p-4 text-destructive"
      >
        <p class="text-sm">
          {{ activeError }}
        </p>
      </div>

      <div
        v-else-if="!folderIsOpen"
        class="flex flex-col items-center justify-center h-full text-center p-4 text-muted-foreground"
      >
        <FolderOpen class="h-12 w-12 mb-2 opacity-50" />
        <p class="text-sm">
          {{ t('folder.noFolder') }}
        </p>
        <p class="text-xs mt-1">
          {{ usingLocalBridge ? t('folder.localBridgeHint') : t('folder.noFolderHint') }}
        </p>
      </div>

      <div v-else class="file-tree-container">
        <div class="text-xs text-muted-foreground mb-2 px-2">
          {{ usingLocalBridge ? (localFolderName || localFolderRoot) : currentFolderHandle?.name }}
        </div>
        <FolderTree
          :nodes="activeTree"
          :selected-path="activeSelectedPath"
          :expanded-paths="expandedPaths"
          @select="handleOpenFile"
          @toggle-expand="handleToggleExpand"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.folder-source-panel {
  background-color: hsl(var(--background));
}

.panel-content {
  min-height: 0;
}

.file-tree-container {
  min-height: 100%;
}

.animate-slider {
  transition: transform 300ms cubic-bezier(0.16, 1, 0.3, 1);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 200ms ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
