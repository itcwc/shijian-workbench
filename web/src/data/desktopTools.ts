import { ref, watch } from 'vue'
import { language, t } from '../i18n'

export const desktop = window.shijianDesktop
const settingsKey = 'shijian.desktop.tools'
const settingsVersion = 2
export const defaultTools: DesktopPreferences = {
  quick: 'Ctrl+Alt+N', capture: 'Ctrl+Alt+S', closeToTray: true,
}

function loadTools(): DesktopPreferences {
  if (desktop) {
    try {
      const settings = JSON.parse(localStorage.getItem(settingsKey) || '{}')
      const valid = (value: unknown) => typeof value === 'string' && (!value || /^Ctrl\+Alt\+[A-Z]$/.test(value))
      if (valid(settings.quick) && valid(settings.capture)) {
        // v0.3.0 automatically saved false at startup, even without a user choice.
        const closeToTray = settings.version === settingsVersion && typeof settings.closeToTray === 'boolean'
          ? settings.closeToTray : defaultTools.closeToTray
        return { quick: settings.quick, capture: settings.capture, closeToTray }
      }
    } catch { /* use defaults */ }
  }
  return { ...defaultTools }
}

export const desktopPreferences = ref(loadTools())
export const bindings = ref({ quick: false, capture: false })

export function startDesktopTools() {
  let revision = 0
  return watch([desktopPreferences, language], async ([prefs, lang]) => {
    if (!desktop) return
    const current = ++revision
    try {
      const active = await desktop.configure({ ...prefs }, lang)
      if (current !== revision) return
      bindings.value = active
      if (prefs.quick && !active.quick || prefs.capture && !active.capture) {
        ElMessage.warning(t('shortcutConflict'))
      }
      localStorage.setItem(settingsKey, JSON.stringify({ ...prefs, version: settingsVersion }))
    } catch {
      ElMessage.error(t('saveError'))
    }
  }, { immediate: true, deep: true })
}
