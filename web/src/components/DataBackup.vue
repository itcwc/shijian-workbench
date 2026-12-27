<script setup lang="ts">
import { countLabel, language, t } from '../i18n'
import { ElMessageBox } from 'element-plus'
import 'element-plus/es/components/message-box/style/css'
import { ref } from 'vue'
import { parseTaskBackup, importWithImages, exportWithImages } from '../data/taskBackup'
import { tasks, todayStr } from '../data/taskStore'

const fileInput = ref<HTMLInputElement | null>(null)
const importing = ref(false)

const exporting = ref(false)
async function exportBackup() {
  if (exporting.value) return
  exporting.value = true
  try {
    download(await exportWithImages(tasks.value))
  } catch {
    ElMessage.error(t('screenshotError'))
  } finally {
    exporting.value = false
  }
}
function download(json: string) {
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${language.value === 'en' ? 'Shijian-backup' : '事间备份'}-${todayStr()}.json`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function importBackup(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || importing.value) return

  importing.value = true
  try {
    const backup = parseTaskBackup(await file.text())
    const prompt = language.value === 'en'
      ? `Replace your current ${countLabel(tasks.value.length)} with ${countLabel(backup.tasks.length)} from the backup?${backup.theme ? ' This will also restore the saved theme.' : ''}`
      : `备份中有 ${backup.tasks.length} 项任务。导入后将替换当前的 ${tasks.value.length} 项任务。${backup.theme ? '同时恢复备份中的主题。' : ''}`
    const confirmed = await ElMessageBox.confirm(
      prompt,
      t('importBackup'),
      { type: 'warning', confirmButtonText: t('replace'), cancelButtonText: t('cancel') },
    ).then(() => true, () => false)
    if (!confirmed) return

    await importWithImages(backup)
    ElMessage.success(language.value === 'en' ? `Imported ${countLabel(backup.tasks.length)}` : `已导入 ${backup.tasks.length} 项任务`)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('importError'))
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <section class="backup-panel" :aria-label="t('backup')">
    <div class="backup-row">
      <div>
        <h2><el-text>{{ t('exportBackup') }}</el-text></h2>
        <el-text tag="p" size="small">{{ language === 'en' ? `Save ${countLabel(tasks.length)} and your theme as a JSON file.` : `将当前 ${tasks.length} 项任务和主题设置保存为 JSON 文件。` }}</el-text>
        <el-text v-if="tasks.some(task => task.screenshots?.length)" tag="p" size="small">{{ t('backupScreenshots') }}</el-text>
      </div>
      <el-button type="primary" :loading="exporting" @click="exportBackup">{{ t('exportJson') }}</el-button>
    </div>

    <div class="backup-row">
      <div>
        <h2><el-text>{{ t('importBackup') }}</el-text></h2>
        <el-text tag="p" size="small">{{ t('importHelp') }}</el-text>
      </div>
      <el-button :loading="importing" @click="fileInput?.click()">{{ t('importJson') }}</el-button>
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importBackup" />
    </div>
  </section>
</template>

<style scoped>
.backup-panel {
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}

.backup-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
  padding: 18px 20px;
}

.backup-row + .backup-row {
  border-top: 1px solid var(--el-border-color-lighter);
}

.backup-row h2 {
  margin: 0;
  font-size: inherit;
  font-weight: 600;
}

.backup-row p {
  margin: 6px 0 0;
  line-height: 1.5;
}
</style>
