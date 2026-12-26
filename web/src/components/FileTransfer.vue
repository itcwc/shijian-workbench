<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  ArrowLeftRight, CheckCircle2, Copy, Download, FileArchive, FilePlus2, Inbox,
  Laptop, QrCode, Send, Smartphone, UploadCloud, Wifi, X,
} from 'lucide-vue-next'
import QRCode from 'qrcode'
import { language, switchLanguage, t } from '../i18n'
import { useTransfer } from '../data/useTransfer'
import TransferHistory from './TransferHistory.vue'

const props = defineProps<{ guest?: boolean }>()
const {
  state, pending, paired, offline, token, origins, files, selected, progress, stage, downloading,
  start, stop, add, send, cancel, download, remove, receipts, revision,
} = useTransfer(!!props.guest)
const address = ref('')
const qr = ref('')
const linkField = ref<HTMLInputElement>()
const picker = ref<HTMLInputElement>()
const dragging = ref(false)
const guide = computed(() => 'https://github.com/itcwc/shijian-workbench/blob/main/' +
  (language.value === 'en' ? 'README.md#run-locally' : 'README_zh.md#本地运行'))
const invitation = computed(() => {
  if (!token.value || !address.value) return ''
  return address.value + '/?view=transfer&lang=' + language.value + '#join=' + token.value
})
watch(origins, list => { address.value = list[0] ?? '' })
watch(invitation, async value => {
  qr.value = ''
  if (!value) return
  const image = await QRCode.toDataURL(value, {
    width: 480, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#122846' },
  })
  if (value === invitation.value) qr.value = image
})

const selection = computed(() => {
  const count = selected.value.length
  const size = formatSize(selected.value.reduce((sum, file) => sum + file.size, 0))
  return count + (language.value === 'zh-CN' ? ' 个文件' : count === 1 ? ' file' : ' files') + ' · ' + size
})
function receiptName(name: string, count: number) {
  if (count === 1) return name
  return language.value === 'zh-CN' ? name + ' 等 ' + count + ' 个文件' : name + ' +' + (count - 1)
}
function time(ms: number) {
  return new Date(ms).toLocaleString(language.value, { hour12: false })
}
function formatSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KiB'
  return (bytes / 1024 ** 2).toFixed(1) + ' MiB'
}

async function copy() {
  try {
    await navigator.clipboard.writeText(invitation.value)
    ElMessage.success(t('transferCopied'))
  } catch {
    linkField.value?.select()
    if (document.execCommand('copy')) ElMessage.success(t('transferCopied'))
  }
}

function choose(event: Event) {
  const input = event.target as HTMLInputElement
  add(input.files)
  input.value = ''
}
function drop(event: DragEvent) {
  dragging.value = false
  add(event.dataTransfer?.files ?? null)
}
</script>

<template>
  <section class="transfer" :class="{ guest }" :aria-label="t('transfer')">
    <div v-if="guest" class="guest-bar">
      <span class="shijian-mark" aria-hidden="true">事</span>
      <strong>{{ t('appName') }}</strong>
      <button class="language-switch" @click="switchLanguage">{{ language === 'en' ? '中文' : 'English' }}</button>
    </div>
    <div class="inner">
      <header class="heading">
        <h1>{{ t('transfer') }}</h1>
        <span v-if="state === 'running'" class="status" :class="{ paired: paired && !offline }" role="status">
          <CheckCircle2 v-if="paired && !offline" :size="15" />
          <Wifi v-else :size="15" />
          {{ t(offline ? 'transferOffline' : guest ? 'transferOnline' : paired ? 'transferJoined' : 'transferWait') }}
        </span>
        <el-button v-if="!guest && state === 'running'" class="end" @click="stop">{{ t('transferStop') }}</el-button>
      </header>

      <div v-if="state !== 'running'" class="panel welcome" :class="{ compact: !guest && (state === 'ready' || state === 'ended') }">
        <div class="devices" aria-hidden="true">
          <Laptop :size="58" /><ArrowLeftRight :size="28" /><Smartphone :size="45" />
        </div>
        <p v-if="state === 'loading'" role="status">{{ t(offline ? 'transferOffline' : 'transferConnecting') }}</p>
        <template v-else-if="state === 'web'">
          <h2>{{ t('transferLocal') }}</h2>
          <p>{{ t('transferInstall') }}</p>
          <div class="actions">
            <a href="https://github.com/itcwc/shijian-workbench/releases/latest" target="_blank" rel="noopener noreferrer" class="primary-link">
              <Download :size="17" /> {{ t('transferWindows') }}
            </a>
            <a :href="guide" target="_blank" rel="noopener noreferrer">{{ t('transferGuide') }} ↗</a>
          </div>
        </template>
        <template v-else>
          <h2>{{ t('transferTitle') }}</h2>
          <p role="status">{{ t(state === 'ended' ? 'transferExpired' : 'transferIntro') }}</p>
          <template v-if="!guest">
            <el-button type="primary" size="large" :loading="pending" @click="start">
              <QrCode :size="18" />{{ t('transferStart') }}
            </el-button>
            <p class="note">{{ t('transferPrivacy') }}</p>
          </template>
        </template>
      </div>

      <div v-else class="columns">
        <aside v-if="!guest" class="panel pairing">
          <h2><QrCode :size="19" /> {{ t('transferScan') }}</h2>
          <template v-if="invitation">
            <img v-if="qr" class="qr-code" :src="qr" :alt="t('transferScan')" />
            <p>{{ t('transferWifi') }}</p>
            <select v-if="origins.length > 1" v-model="address" :aria-label="t('transferAddress')">
              <option v-for="url in origins" :key="url" :value="url">{{ url.replace('http://', '') }}</option>
            </select>
            <div class="copy">
              <input ref="linkField" :value="invitation" class="invite-link" :aria-label="t('transferLink')" readonly @click="linkField?.select()" />
              <button :aria-label="t('transferCopy')" :title="t('transferCopy')" @click="copy"><Copy :size="17" /></button>
            </div>
          </template>
          <p v-else>{{ t('transferNoAddress') }}</p>
        </aside>
        <div class="batches">
          <div class="panel send-panel" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="drop">
            <div class="panel-title">
              <h2><Send :size="18" />{{ t('transferSend') }}</h2>
              <button v-if="selected.length && !stage" class="link" @click="picker?.click()">
                <FilePlus2 :size="15" />{{ t('transferMore') }}
              </button>
            </div>
            <input ref="picker" hidden type="file" multiple @change="choose" />
            <button v-if="!selected.length" class="drop-zone" :class="{ dragging }" @click="picker?.click()" @dragleave="dragging = false">
              <UploadCloud :size="32" />
              <strong>{{ t(guest ? 'transferPick' : 'transferDrop') }}</strong>
              <span>{{ t(guest ? 'transferReceiveLimit' : 'transferLimit') }}</span>
            </button>
            <template v-else>
              <ul class="selection">
                <li v-for="(file, i) in selected" :key="i">
                  <span class="name" :title="file.name">{{ file.name }}</span>
                  <small>{{ formatSize(file.size) }}</small>
                  <button v-if="!stage" :aria-label="t('remove') + ' ' + file.name" @click="selected = selected.filter((_, index) => i !== index)">
                    <X :size="16" />
                  </button>
                </li>
              </ul>
              <div class="send-actions">
                <template v-if="stage">
                  <span role="status">{{ t(stage) }} {{ Math.round(progress * 100) }}%</span>
                  <progress :value="progress" max="1" />
                  <el-button @click="cancel">{{ t('cancel') }}</el-button>
                </template>
                <template v-else>
                  <span>{{ selection }}</span>
                  <el-button type="primary" :disabled="offline" @click="send">{{ t('transferSend') }}</el-button>
                </template>
              </div>
            </template>
          </div>

          <section v-if="files.length" class="panel history" :class="{ received: guest }">
            <h2><Inbox :size="19" />{{ t(guest ? 'transferAvailable' : 'transferShared') }}</h2>
            <ul>
              <li v-for="file in files" :key="file.id">
                <FileArchive class="zip" :size="26" />
                <div class="archive">
                  <strong>{{ file.name }}</strong>
                  <small>{{ time(file.createdAt) }} · {{ formatSize(file.size) }}</small>
                </div>
                <el-button v-if="guest" type="primary" plain :loading="downloading === file.id" :disabled="!!downloading" @click="download(file)">
                  {{ t('transferDownload') }}
                </el-button>
                <el-button v-else @click="remove(file)">{{ t('transferRevoke') }}</el-button>
              </li>
            </ul>
          </section>
          <section v-if="guest && receipts.length" class="panel history">
            <h2><CheckCircle2 :size="19" />{{ t('transferSaved') }}</h2>
            <ul>
              <li v-for="receipt in receipts" :key="receipt.createdAt">
                <div class="archive">
                  <strong>{{ receiptName(receipt.name, receipt.count) }}</strong>
                  <small>{{ time(receipt.createdAt) }} · {{ formatSize(receipt.size) }}</small>
                </div>
              </li>
            </ul>
          </section>
          <div class="notes">
            <p>{{ t('transferLifetime') }}</p>
            <p>{{ t('transferPrivacy') }}</p>
          </div>
        </div>
      </div>
      <TransferHistory v-if="!guest && state !== 'web' && state !== 'loading'" :revision="revision" />
    </div>
  </section>
</template>

<style scoped src="./file-transfer.css"></style>
