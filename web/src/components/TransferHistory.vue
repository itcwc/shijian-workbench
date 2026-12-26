<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Copy, Folder, FolderOpen, RefreshCw } from 'lucide-vue-next'
import { language } from '../i18n'

const props = defineProps<{ revision: number }>()
const labels = {
  inbox: ['接收文件夹', 'Received files folder'],
  open: ['打开接收文件夹', 'Open folder'],
  locate: ['打开所在文件夹', 'Open containing folder'],
  copy: ['复制路径', 'Copy path'],
  copied: ['已复制文件夹路径', 'Folder path copied'],
  copyFailed: ['请手动复制文件夹路径。', 'Please copy the folder path manually.'],
  openFailed: ['无法打开文件夹，请检查文件夹是否存在。', 'Could not open the folder. Check whether it still exists.'],
  title: ['传输记录', 'Transfer history'],
  refresh: ['刷新状态', 'Refresh status'],
  loading: ['正在读取传输记录…', 'Loading transfer history…'],
  failed: ['无法更新传输记录，请刷新重试。', 'Could not update transfer history. Refresh to try again.'],
  empty: ['还没有传输记录。收发后，每个文件的状态都会显示在这里。', 'Each file you send or receive will appear here with its status.'],
  file: ['文件名', 'File name'],
  size: ['大小', 'Size'],
  direction: ['方向', 'Direction'],
  time: ['传输时间', 'Transfer time'],
  status: ['状态', 'Status'],
  received: ['接收', 'Received'],
  sent: ['发送', 'Sent'],
  present: ['在本机', 'On this computer'],
  missing: ['已删除或移走', 'Deleted or moved'],
  changed: ['已变更', 'Modified'],
  available: ['可下载', 'Available'],
  expired: ['共享已过期', 'Share expired'],
  removed: ['共享已撤回', 'Share withdrawn'],
  previous: ['上一页', 'Previous page'],
  next: ['下一页', 'Next page'],
} as const
const label = (key: keyof typeof labels) => labels[key][language.value === 'en' ? 1 : 0]

interface Entry {
  id: string
  name: string
  size: number
  from: 'host' | 'guest'
  createdAt: number
  status: 'present' | 'missing' | 'changed' | 'available' | 'expired' | 'removed'
  folder: string
}
interface HistoryPage {
  inboxDir: string
  canOpen: boolean
  total: number
  items: Entry[]
}

const limit = 20
const headers = { 'X-Transfer-Role': 'host' }
const history = shallowRef<HistoryPage>()
const offset = ref(0)
const busy = ref(false)
const failed = ref(false)
const opening = ref(false)
let active = false
let request: AbortController | undefined

const time = computed(() => new Intl.DateTimeFormat(language.value, {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}))
function size(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1024 ** 2 ? (bytes / 1024).toFixed(1) + ' KiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}

async function load(start = offset.value) {
  if (!active) return
  request?.abort()
  const controller = new AbortController()
  request = controller
  busy.value = true
  failed.value = false
  try {
    const response = await fetch('/api/transfer/history?offset=' + start + '&limit=' + limit, {
      headers, signal: controller.signal,
    })
    if (!response.ok) throw new Error()
    const result: HistoryPage = await response.json()
    if (controller.signal.aborted) return
    history.value = result
    offset.value = start
  } catch {
    if (!controller.signal.aborted) failed.value = true
  } finally {
    if (request === controller) busy.value = false
  }
}

function refresh() { void load() }
function activate() {
  if (active) return
  active = true
  window.addEventListener('focus', refresh)
  refresh()
}
function deactivate() {
  active = false
  request?.abort()
  window.removeEventListener('focus', refresh)
}
onMounted(activate)
onActivated(activate)
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
watch(() => props.revision, () => { void load(0) })

function pathFor(folder = '') {
  const root = history.value?.inboxDir ?? ''
  const separator = root.includes('\\') ? '\\' : '/'
  return folder ? root + separator + folder.replace(/[\\/]/g, separator) : root
}
async function copyPath(folder = '') {
  try {
    await navigator.clipboard.writeText(pathFor(folder))
    ElMessage.success(label('copied'))
  } catch {
    ElMessage.warning(label('copyFailed'))
  }
}
async function openFolder(item?: Entry) {
  if (!history.value?.canOpen) return copyPath(item?.folder)
  if (opening.value) return
  opening.value = true
  try {
    const url = '/api/transfer/folder' + (item ? '/' + encodeURIComponent(item.id) : '')
    const response = await fetch(url, { headers, method: 'POST' })
    if (!response.ok) throw new Error()
  } catch {
    ElMessage.error(label('openFailed'))
    refresh()
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <section class="transfer-history" :aria-label="label('title')" :aria-busy="busy">
    <div v-if="history" class="inbox">
      <Folder class="folder" :size="22" aria-hidden="true" />
      <div class="location">
        <h2>{{ label('inbox') }}</h2>
        <div class="path-line">
          <span class="inbox-path" dir="ltr">{{ history.inboxDir }}</span>
          <button v-if="history.canOpen" :title="label('copy')" :aria-label="label('copy')" @click="copyPath()"><Copy :size="15" /></button>
        </div>
      </div>
      <el-button type="primary" plain :disabled="opening" @click="openFolder()">
        <component :is="history.canOpen ? FolderOpen : Copy" :size="16" />
        {{ label(history.canOpen ? 'open' : 'copy') }}
      </el-button>
    </div>

    <header>
      <h2>{{ label('title') }}</h2>
      <span v-if="history?.total" class="count">{{ history.total }}</span>
      <button class="refresh" :disabled="busy" :aria-label="label('refresh')" :title="label('refresh')" @click="refresh">
        <RefreshCw :size="14" /><span>{{ label('refresh') }}</span>
      </button>
    </header>
    <p v-if="failed" class="error" role="alert">{{ label('failed') }}</p>
    <p v-else-if="!history?.items.length" role="status">{{ label(busy ? 'loading' : 'empty') }}</p>
    <template v-if="history && history.items.length">
      <div class="labels row" aria-hidden="true">
        <span>{{ label('file') }}</span><span>{{ label('direction') }}</span><span>{{ label('size') }}</span>
        <span>{{ label('time') }}</span><span>{{ label('status') }}</span>
      </div>
      <ul>
        <li v-for="(item, index) in history.items" :key="item.id + ':' + index" class="file-row row">
          <bdi class="filename" :title="item.name">{{ item.name }}</bdi>
          <span class="direction">
            <ArrowDownLeft v-if="item.from === 'guest'" :size="15" /><ArrowUpRight v-else :size="15" />
            {{ label(item.from === 'guest' ? 'received' : 'sent') }}
          </span>
          <span class="size">{{ size(item.size) }}</span>
          <time :datetime="new Date(item.createdAt).toISOString()">{{ time.format(item.createdAt) }}</time>
          <span class="file-state" :class="item.status">{{ label(item.status) }}</span>
          <button v-if="item.from === 'guest'" class="locate" :disabled="opening"
            :aria-label="label(history.canOpen ? 'locate' : 'copy') + ' ' + item.name"
            :title="label(history.canOpen ? 'locate' : 'copy') + ' · ' + pathFor(item.folder)" @click="openFolder(item)">
            <component :is="history.canOpen ? FolderOpen : Copy" :size="17" />
          </button>
        </li>
      </ul>
      <footer v-if="history.total > limit">
        <button :disabled="busy || offset === 0" :aria-label="label('previous')" @click="load(offset - limit)"><ChevronLeft :size="17" /></button>
        <span>{{ offset + 1 }}–{{ offset + history.items.length }} / {{ history.total }}</span>
        <button :disabled="busy || offset + limit >= history.total" :aria-label="label('next')" @click="load(offset + limit)"><ChevronRight :size="17" /></button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.transfer-history {
  container-type: inline-size;
  margin-top: 16px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--el-bg-color);
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.inbox, header, footer, .path-line, .direction, button:not(.el-button) { display: flex; align-items: center; gap: 8px; }
.inbox { flex-wrap: wrap; gap: 14px; padding: 16px 22px; border-bottom: 1px solid var(--border); }
.folder { color: var(--el-color-primary); background: var(--el-color-primary-light-9); box-sizing: content-box; padding: 10px; border-radius: 10px; }
.location { flex: 1 1 200px; min-width: 0; }
.path-line { margin-top: 2px; min-height: 26px; }
.inbox-path { overflow-wrap: anywhere; user-select: all; }
.inbox .el-button svg { margin-right: 6px; }
h2 { font-size: 16px; color: var(--el-text-color-primary); font-weight: 600; margin: 0; }
header { padding: 12px 22px; }
.count { font-size: 12px; padding: 2px 7px; border-radius: 10px; background: var(--el-fill-color); }
button:not(.el-button) {
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
  padding: 6px;
  border-radius: 5px;
  font: inherit;
}
button:not(.el-button):disabled { color: var(--el-text-color-disabled); cursor: default; }
button:not(.el-button):enabled:hover { background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.refresh { margin-left: auto; }
p { text-align: center; margin: 6px 18px 24px; }
.error { color: var(--el-color-danger); }
ul { margin: 0; padding: 0; list-style: none; }
.row { display: grid; grid-template-columns: minmax(0, 1fr) 88px 76px 152px 112px 30px; align-items: center; column-gap: 12px; padding: 10px 22px; }
.labels { font-size: 12px; background: var(--el-fill-color-lighter); }
.file-row { min-height: 49px; }
.file-row + .file-row, footer { border-top: 1px solid var(--border); }
.filename { color: var(--el-text-color-primary); font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.direction { gap: 4px; }
.size, time, footer { font-variant-numeric: tabular-nums; font-size: 12px; }
.file-state { font-size: 12px; display: flex; gap: 6px; align-items: center; }
.file-state::before { content: ''; width: 7px; height: 7px; background: var(--el-text-color-placeholder); border-radius: 50%; flex-shrink: 0; }
.present::before { background: var(--el-color-success); }
.available::before { background: var(--el-color-primary); }
.changed::before, .missing::before { background: var(--el-color-warning); }
footer { justify-content: flex-end; padding: 10px 16px; }
@container (max-width: 770px) {
  .inbox, header, .row { padding-inline: 16px; }
  .labels { display: none; }
  .file-row { grid-template-columns: auto auto auto 1fr 30px; gap: 7px 14px; padding-block: 14px; }
  .filename { grid-column: 1 / -2; white-space: normal; overflow-wrap: anywhere; }
  .direction, .size, time, .file-state { grid-row: 2; }
  .locate { grid-column: -2; grid-row: 1 / 3; justify-self: end; }
}
@container (max-width: 560px) {
  .folder { display: none; }
  .inbox .el-button { width: 100%; }
  .file-row { grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px 12px; }
  .locate { grid-row: 1; }
  time { grid-row: 3; grid-column: 1 / -1; }
  .file-state { grid-row: 2; grid-column: -2; }
}
@container (max-width: 330px) {
  .refresh span { display: none; }
  .file-state { grid-row: 3; grid-column: 1 / -1; }
  time { grid-row: 4; }
}
</style>
