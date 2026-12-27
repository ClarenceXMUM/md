<script setup lang="ts">
import { useLocalFolderFileSync } from '@/composables/useLocalFolderFileSync'
import { useLocalFolderStore } from '@/stores/localFolder'

const { t } = useI18n()
const localFolderStore = useLocalFolderStore()
const { conflict } = storeToRefs(localFolderStore)
const { reloadFromDisk, keepEditorAndOverwrite } = useLocalFolderFileSync()
</script>

<template>
  <div
    v-if="conflict"
    class="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50"
    role="status"
  >
    <p>
      {{ t('folder.conflictMessage', { path: conflict.path }) }}
    </p>
    <div class="flex gap-2">
      <Button size="sm" variant="outline" class="h-7 text-xs" @click="reloadFromDisk">
        {{ t('folder.reloadFromDisk') }}
      </Button>
      <Button size="sm" class="h-7 text-xs" @click="keepEditorAndOverwrite">
        {{ t('folder.keepEditorChanges') }}
      </Button>
    </div>
  </div>
</template>
