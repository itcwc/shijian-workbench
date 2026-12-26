import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import { t } from '../i18n'
import { createTransferArchive } from './transferArchive'

interface Archive {
  id: string
  name: string
  size: number
  createdAt: number
}

const endpoint = '/api/transfer/'
const maxSize = 512 * 1024 ** 2

export function useTransfer(guest: boolean) {
  const role = guest ? 'guest' : 'host'
  const state = ref<'loading' | 'web' | 'ready' | 'running' | 'ended'>('loading')
  const pending = ref(false)
  const paired = ref(false)
  const offline = ref(false)
  const origins = ref<string[]>([])
  const token = ref('')
  const files = shallowRef<Archive[]>([])
  const revision = ref(0)
  const receipts = shallowRef<{ createdAt: number; name: string; size: number; count: number }[]>([])
  let lastBatch = ''
  let received = 0
  const selected = shallowRef<File[]>([])
  const progress = ref(0)
  const stage = ref<'transferPack' | 'transferSending'>()
  const downloading = ref('')
  let timer: number | undefined
  let reading: AbortController | undefined
  let operation: AbortController | undefined

  function headers() {
    return { 'X-Transfer-Role': role, Authorization: 'Bearer ' + token.value }
  }

  function reset(ended = true) {
    window.clearTimeout(timer)
    reading?.abort()
    operation?.abort()
    token.value = ''
    origins.value = []
    files.value = []
    receipts.value = []
    lastBatch = ''
    received = 0
    revision.value++
    selected.value = []
    paired.value = offline.value = false
    state.value = ended ? 'ended' : 'ready'
  }

  function report(error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    if (error === 401) return reset()
    ElMessage.error(t(error === 507 ? 'transferFull' : error === 413 ? 'transferOver' : 'transferError'))
  }

  async function refresh() {
    const current = token.value
    if (!current) return
    window.clearTimeout(timer)
    reading?.abort()
    const controller = new AbortController()
    reading = controller
    const timeout = window.setTimeout(() => controller.abort(), 10000)
    try {
      const res = await fetch(endpoint + 'files', { headers: headers(), signal: controller.signal })
      if (reading !== controller || current !== token.value) return
      if (res.status === 401 || res.status === 403) return reset()
      if (!res.ok) throw res.status
      const result = await res.json()
      if (reading !== controller || current !== token.value) return
      files.value = result.files.reverse()
      if (!guest && result.received > received) ElMessage.success(t('transferSaved'))
      received = result.received
      const batch = [result.received, ...files.value.map(file => file.id)].join(',')
      if (batch !== lastBatch) {
        lastBatch = batch
        revision.value++
      }
      paired.value = result.paired
      offline.value = false
      state.value = 'running'
    } catch {
      if (reading === controller && current === token.value) offline.value = true
    } finally {
      window.clearTimeout(timeout)
      if (reading === controller && current === token.value) {
        reading = undefined
        window.clearTimeout(timer)
        timer = window.setTimeout(refresh, 2000)
      }
    }
  }

  async function start() {
    if (pending.value) return
    pending.value = true
    try {
      const res = await fetch(endpoint + 'session', { method: 'POST', headers: { 'X-Transfer-Role': role } })
      if (!res.ok) throw res.status
      const session = await res.json()
      token.value = session.token
      origins.value = session.origins
      state.value = 'running'
      void refresh()
    } catch (error) { report(error) }
    finally { pending.value = false }
  }

  function closeSession() {
    return fetch(endpoint + 'session', { method: 'DELETE', headers: headers(), keepalive: true })
  }

  async function stop() {
    const ok = await ElMessageBox.confirm(t('transferWarning'), t('transferStop'), {
      confirmButtonText: t('transferEnd'), cancelButtonText: t('cancel'), type: 'warning',
    }).then(() => true, () => false)
    if (!ok || !token.value) return
    try {
      const res = await closeSession()
      if (!res.ok) throw res.status
      reset(false)
    } catch (error) { report(error) }
  }

  function add(list: FileList | null) {
    if (!list?.length || stage.value) return
    const next = selected.value.concat(Array.from(list))
    if (next.length > 500 || next.reduce((sum, file) => sum + file.size, 0) > maxSize) {
      return ElMessage.warning(t('transferOver'))
    }
    selected.value = next
  }

  function upload(batch: File[], archive: File | undefined, signal: AbortSignal) {
    const manifest = new Blob([JSON.stringify(batch.map(({ name, size }) => ({ name, size })))])
    return new Promise<{ createdAt: number; size: number; count: number }>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', endpoint + 'files')
      for (const [name, value] of Object.entries(headers())) xhr.setRequestHeader(name, value)
      xhr.setRequestHeader('X-Manifest-Bytes', String(manifest.size))
      if (archive) xhr.setRequestHeader('X-File-Name', encodeURIComponent(archive.name))
      xhr.responseType = 'json'
      xhr.upload.onprogress = e => { if (e.lengthComputable) progress.value = e.loaded / e.total }
      xhr.onload = () => xhr.status === 201 ? resolve(xhr.response) : reject(xhr.status)
      xhr.onerror = () => reject(xhr.status)
      xhr.onabort = () => reject(signal.reason)
      signal.throwIfAborted()
      signal.addEventListener('abort', () => xhr.abort(), { once: true })
      xhr.send(new Blob([manifest, ...(archive ? [archive] : batch)]))
    })
  }

  async function send() {
    if (stage.value || !selected.value.length || !token.value) return
    operation = new AbortController()
    const { signal } = operation
    try {
      const batch = selected.value
      let archive: File | undefined
      if (!guest) {
        stage.value = 'transferPack'
        archive = await createTransferArchive(batch, value => { progress.value = value }, signal)
      }
      progress.value = 0
      stage.value = 'transferSending'
      const receipt = await upload(batch, archive, signal)
      if (guest) receipts.value = [{ ...receipt, name: batch[0].name }, ...receipts.value]
      selected.value = []
      ElMessage.success(t(guest ? 'transferSaved' : 'transferSent'))
      void refresh()
    } catch (error) { report(error) }
    finally { stage.value = undefined; operation = undefined }
  }

  async function download(file: Archive) {
    if (downloading.value) return
    downloading.value = file.id
    try {
      const res = await fetch(endpoint + 'files/' + file.id, { headers: headers() })
      if (!res.ok) throw res.status
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await res.blob())
      link.download = file.name
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch (error) { report(error) }
    finally { downloading.value = '' }
  }

  async function remove(file: Archive) {
    const ok = await ElMessageBox.confirm(t('transferDelete'), file.name, {
      confirmButtonText: t('transferRevoke'), cancelButtonText: t('cancel'), type: 'warning',
    }).then(() => true, () => false)
    if (!ok) return
    try {
      const res = await fetch(endpoint + 'files/' + file.id, { method: 'DELETE', headers: headers() })
      if (!res.ok) throw res.status
      void refresh()
    } catch (error) { report(error) }
  }

  function leave() {
    if (!guest && token.value) {
      void closeSession().catch(() => {})
      reset()
    }
  }

  onMounted(async () => {
    if (guest) {
      const key = location.hash.slice('#join='.length)
      if (location.protocol !== 'http:' || !/^[\w-]{43}$/.test(key)) return reset()
      token.value = key
      return refresh()
    }
    window.addEventListener('pagehide', leave)
    // A development preview or GitHub Pages build has no local service.
    if (['127.0.0.1', 'localhost'].includes(location.hostname)) {
      try {
        const response = await fetch(endpoint + 'status')
        if (response.ok && (await response.json()).host) {
          state.value = 'ready'
          return
        }
      } catch { /* Show local setup instructions below. */ }
    }
    state.value = 'web'
  })
  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', leave)
    leave()
    reset()
  })

  return {
    state, pending, paired, offline, token, origins, files, selected, progress, stage, downloading, receipts, revision,
    start, stop, add, send, cancel: () => operation?.abort(), download, remove,
  }
}
