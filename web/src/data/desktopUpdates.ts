import { ref } from 'vue'
import { t } from '../i18n'

const desktop = window.shijianDesktop
export const updateState = ref<UpdateState>()
export const updateNotice = ref<string>()
export const savingAutoCheck = ref(false)
export const checkingManually = ref(false)

function sync(state: UpdateState) {
  updateState.value = state
  if (!state.enabled || state.status === 'current' || (state.latest && state.latest !== updateNotice.value)) {
    updateNotice.value = undefined
  }
}

export function startDesktopUpdates() {
  if (!desktop?.onUpdateState || !desktop.getUpdateState) return () => {}
  let active = true
  let shown: string | undefined
  const stop = desktop.onUpdateState(state => {
    sync(state)
    if (!checkingManually.value && state.notify && state.enabled && state.status === 'available' && state.latest && state.latest !== shown) {
      shown = state.latest
      updateNotice.value = state.latest
    }
  })
  // An automatic check may finish before the initial snapshot arrives.
  desktop.getUpdateState().then(state => {
    if (active && !updateState.value) sync(state)
  }).catch(() => { /* A later check will supply the state. */ })
  return () => {
    active = false
    stop()
    updateState.value = undefined
    updateNotice.value = undefined
  }
}

export async function setAutoCheck(enabled: boolean | string | number) {
  if (!desktop || savingAutoCheck.value || checkingManually.value) return
  savingAutoCheck.value = true
  try {
    sync(await desktop.setAutoCheck(enabled === true))
  } catch {
    ElMessage.error(t('autoCheckFailed'))
  } finally { savingAutoCheck.value = false }
}

export async function checkForUpdates() {
  if (!desktop || !updateState.value || savingAutoCheck.value || checkingManually.value || updateState.value.status === 'checking') return
  checkingManually.value = true
  try {
    sync(await desktop.checkForUpdates())
  } catch {
    if (updateState.value) updateState.value.status = 'failed'
  } finally { checkingManually.value = false }
}

export function openRelease() {
  desktop?.openRelease()
  updateNotice.value = undefined
}
