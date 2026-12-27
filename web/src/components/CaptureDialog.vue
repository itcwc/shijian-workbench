<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { Copy, Download, ScanText, Scissors } from 'lucide-vue-next'
import { desktop } from '../data/desktopTools'
import { t } from '../i18n'
import { displayText, tasks } from '../data/taskStore'
import { appendToDraft, beginDraft, saveDraft, type CaptureInsert } from '../data/taskEditor'

const props = defineProps<{ capture: DesktopCapture; draft?: boolean }>()
const emit = defineEmits<{ close: []; insertDraft: [value: CaptureInsert] }>()
const visible = ref(true)
const recognizing = ref(false)
const saving = ref(false)
const text = ref('')
const ocrError = ref('')
const includeText = ref(false)
const attach = ref(true)
const target = ref('')
const title = ref('')
const language = ref<'' | 'zh-CN' | 'en'>('')
let active = true
onBeforeUnmount(() => { active = false })
const defaultTitle = computed(() => text.value.trim().split('\n')[0].slice(0, 48) || t('captureTask') + ' ' + new Date().toLocaleTimeString())
const hasText = computed(() => !!text.value.trim())
const canInsert = computed(() => attach.value || (includeText.value && hasText.value))

async function imageAction(copy: boolean) {
  if (!desktop) return
  try {
    const result = await (copy ? desktop.copyImage() : desktop.saveImage())
    if (result.ok) ElMessage.success(t(copy ? 'copiedItem' : 'imageSaved'))
    else if (result.error !== 'canceled') ElMessage.error(t('imageActionError'))
  } catch { ElMessage.error(t('imageActionError')) }
}

async function recognize() {
  if (!desktop || recognizing.value) return
  recognizing.value = true
  ocrError.value = ''
  try {
    const result = await desktop.recognize(language.value || undefined)
    if (!active) return
    if (result.ok) {
      text.value = result.text
      includeText.value = true
    } else {
      ocrError.value = t(result.error === 'unavailable' ? 'ocrUnavailable' : result.error === 'empty' ? 'ocrEmpty' : 'ocrFailed')
    }
  } catch { ocrError.value = t('ocrFailed') }
  finally { recognizing.value = false }
}

async function copyText() {
  try {
    await navigator.clipboard.writeText(text.value)
    ElMessage.success(t('copiedItem'))
  } catch { ElMessage.error(t('imageActionError')) }
}

async function insert() {
  if (saving.value || !canInsert.value || recognizing.value) return
  const value = { image: attach.value ? props.capture.image : undefined, text: includeText.value ? text.value.trim() : '' }
  saving.value = true
  try {
    if (props.draft) {
      emit('insertDraft', value)
    } else {
      const task = tasks.value.find(item => item.id === target.value)
      if (target.value && !task) return ElMessage.error(t('taskChanged'))
      const draft = beginDraft(task)
      if (!task) draft.title = title.value.trim() || defaultTitle.value
      appendToDraft(draft, value)
      await saveDraft(draft)
    }
    ElMessage.success(t(props.draft ? 'addedToDraft' : 'captureAdded'))
    visible.value = false
  } catch { ElMessage.error(t('screenshotError')) }
  finally { saving.value = false }
}
</script>

<template>
  <el-dialog v-model="visible" append-to-body align-center width="min(880px, 95vw)" class="capture-review"
    :title="t('capturePreview')" :close-on-click-modal="false" :close-on-press-escape="!saving" :show-close="!saving" @close="emit('close')">
    <template #header>
      <div class="heading"><Scissors :size="18" />{{ t('capturePreview') }}<small>{{ capture.width }} × {{ capture.height }} px</small></div>
    </template>
    <div class="review-grid">
      <div class="preview">
        <div class="canvas"><img :src="capture.image" :alt="t('capturePreview')" /></div>
        <div class="actions">
          <el-button @click="imageAction(true)"><Copy :size="15" />{{ t('copyImage') }}</el-button>
          <el-button @click="imageAction(false)"><Download :size="15" />{{ t('saveImage') }}</el-button>
        </div>
      </div>
      <div class="ocr">
        <div class="actions">
          <el-button type="primary" plain :loading="recognizing" @click="recognize"><ScanText :size="16" />{{ t('offlineOcr') }}</el-button>
          <select v-model="language" :disabled="recognizing" :aria-label="t('language')">
            <option value="">{{ t('autoLanguage') }}</option>
            <option value="zh-CN">简体中文</option>
            <option value="en">English</option>
          </select>
        </div>
        <textarea v-model="text" :disabled="recognizing" :aria-label="t('offlineOcr')" :placeholder="t('ocrHelp')" spellcheck="false" />
        <small v-if="ocrError" role="alert">{{ ocrError }}</small>
        <el-button :disabled="!hasText" @click="copyText"><Copy :size="15" />{{ t('copyText') }}</el-button>
      </div>
    </div>
    <div class="destination">
      <strong v-if="draft">{{ t('draftTask') }}</strong>
      <template v-else>
        <el-select v-model="target" filterable :empty-values="[null, undefined]" :aria-label="t('addToTask')" class="destination-select">
          <el-option :value="''" :label="t('newTask')" />
          <el-option v-for="task in tasks" :key="task.id" :label="displayText(task).title" :value="task.id" />
        </el-select>
        <el-input v-if="!target" v-model="title" :aria-label="t('captureTitle')" :placeholder="defaultTitle" />
      </template>
    </div>
    <template #footer>
      <div class="actions footer">
        <label><input v-model="attach" type="checkbox">{{ t('attachImage') }}</label>
        <label><input v-model="includeText" type="checkbox" :disabled="!hasText">{{ t('includeText') }}</label>
        <el-button :disabled="saving" @click="visible = false">{{ t('closePreview') }}</el-button>
        <el-button :loading="saving" :disabled="!canInsert || recognizing" type="primary" @click="insert">
          {{ t(draft || target ? 'addToTask' : 'newTask') }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
:global(.capture-review) { padding: 22px; border-radius: 12px; max-height: 94vh; overflow: auto; }
.heading, .actions, .destination, label { display: flex; align-items: center; gap: 10px; }
.heading { color: var(--el-text-color-primary); font-size: 17px; font-weight: 600; }
.heading small { color: var(--el-text-color-secondary); font-size: 12px; font-weight: 400; }
.heading svg { color: var(--el-color-primary); }
.review-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 20px; }
.preview, .ocr { display: flex; flex-direction: column; gap: 12px; min-height: clamp(256px, 44vh, 400px); }
.canvas { position: relative; flex: 1; background: var(--el-fill-color-light); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
.canvas img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.actions { flex-wrap: wrap; }
.actions .el-button { margin: 0; }
.el-button svg { margin-right: 6px; }
textarea, select { border: 1px solid var(--el-border-color); background: var(--el-bg-color); border-radius: 6px; color: var(--el-text-color-primary); font: inherit; outline-color: var(--el-color-primary); }
select { padding: 0 8px; height: 32px; flex: 1; min-width: 96px; }
textarea { flex: 1; width: 100%; padding: 12px; line-height: 1.65; resize: none; font-size: 14px; }
.ocr small { color: var(--el-color-danger); }
.ocr > button { align-self: start; }
.destination { border-top: 1px solid var(--border); padding-top: 18px; margin-top: 18px; }
.destination-select { flex: 0 1 55%; min-width: 230px; }
.footer { gap: 14px; }
.footer label { gap: 4px; font-size: 14px; color: var(--el-text-color-regular); cursor: pointer; }
.footer input { accent-color: var(--el-color-primary); width: 15px; height: 15px; }
.footer .el-button:first-of-type { margin-left: auto; }
</style>
