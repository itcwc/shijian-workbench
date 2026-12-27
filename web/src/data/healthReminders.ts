import { language, t } from '../i18n'
import { shallowRef, watch } from 'vue'
import { latestReminderTime, MINUTE_MS, validReminder, type DailyReminder } from '../../../desktop/reminder-clock.mjs'

export { latestReminderTime, type DailyReminder }

const SETTINGS_KEY = 'wb_health_reminders_v1'
const CHECK_INTERVAL_MS = 15_000

export const HEALTH_REMINDERS = [
  { id: 'water', get label() { return t('water') }, get message() { return t('drinkMessage') } },
  { id: 'walk', get label() { return t('walk') }, get message() { return t('walkMessage') } },
] as const

type ReminderId = typeof HEALTH_REMINDERS[number]['id']
type BrowserNotificationStatus = NotificationPermission | 'unsupported'

export type HealthReminderSettings = Record<ReminderId, DailyReminder>

function defaultSettings(): HealthReminderSettings {
  return {
    water: { enabled: false, start: '09:00', end: '18:00', intervalMinutes: 60 },
    walk: { enabled: false, start: '09:00', end: '18:00', intervalMinutes: 90 },
  }
}

function loadSettings(): HealthReminderSettings {
  const defaults = defaultSettings()
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<HealthReminderSettings>
    return {
      water: validReminder(saved?.water) ? saved.water : defaults.water,
      walk: validReminder(saved?.walk) ? saved.walk : defaults.walk,
    }
  } catch {
    return defaults
  }
}

export const healthReminderSettings = shallowRef(loadSettings())

export function saveHealthReminderSettings(settings: HealthReminderSettings) {
  for (const { id, label } of HEALTH_REMINDERS) {
    if (!validReminder(settings[id])) {
      throw new Error(language.value === 'en'
        ? `${label} needs different start and end times and a whole number of minutes from 1 to 1440.`
        : `${label}的开始和结束时间须不同，间隔须为 1 到 1440 分钟的整数。`)
    }
  }
  const saved = { water: { ...settings.water }, walk: { ...settings.walk } }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved))
  } catch {
    throw new Error(t('saveHealthError'))
  }
  healthReminderSettings.value = saved
}

export function browserNotificationStatus(): BrowserNotificationStatus {
  if (!window.isSecureContext || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export function showHealthNotification(title: string, body: string, tag?: string): boolean {
  if (browserNotificationStatus() !== 'granted') return false
  try {
    new Notification(title, { body, tag })
    return true
  } catch {
    return false
  }
}

export const desktopReminderStatus = shallowRef<'checking' | 'ready' | 'failed'>('checking')

function startDesktopReminders(desktop: NonNullable<Window['shijianDesktop']>) {
  const failed = () => { desktopReminderStatus.value = 'failed' }
  const unsubscribe = desktop.onReminderFailed(failed)
  const stop = watch([healthReminderSettings, language], async ([settings, lang], _, cleanup) => {
    let current = true
    cleanup(() => { current = false })
    desktopReminderStatus.value = 'checking'
    const ok = await desktop.syncReminders(settings, lang).catch(() => false)
    if (current && desktopReminderStatus.value === 'checking') {
      desktopReminderStatus.value = ok ? 'ready' : 'failed'
    }
  }, { immediate: true })
  return () => {
    stop()
    unsubscribe()
  }
}

export function startHealthReminderScheduler() {
  // Windows uses a main-process timer. Never run a second timer in its renderer.
  if (window.shijianDesktop) return startDesktopReminders(window.shijianDesktop)

  const lastDelivered = new Map<ReminderId, number>()
  let active = true
  const currentMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS
  let scheduleStarted = currentMinute()

  function checkReminders() {
    if (browserNotificationStatus() !== 'granted') return
    const now = new Date()

    for (const reminder of HEALTH_REMINDERS) {
      const due = latestReminderTime(healthReminderSettings.value[reminder.id], now)
      if (due === undefined || due < scheduleStarted || lastDelivered.get(reminder.id) === due) continue

      const key = `${SETTINGS_KEY}_${reminder.id}_sent`
      const mark = String(due)
      const dispatch = () => {
        if (!active || due < scheduleStarted || lastDelivered.get(reminder.id) === due ||
          latestReminderTime(healthReminderSettings.value[reminder.id], new Date()) !== due) return

        try {
          if (localStorage.getItem(key) === mark) {
            lastDelivered.set(reminder.id, due)
            return
          }
        } catch {
          /* 当前标签页仍可去重。 */
        }
        if (!showHealthNotification(reminder.label, reminder.message, `${reminder.id}-${mark}`)) return
        lastDelivered.set(reminder.id, due)
        try {
          localStorage.setItem(key, mark)
        } catch {
          /* 当前标签页已记录发送。 */
        }
      }

      if (navigator.locks) void navigator.locks.request(key, dispatch).catch(dispatch)
      else dispatch()
    }
  }

  function syncSettings(event: StorageEvent) {
    if (event.key === SETTINGS_KEY || event.key === null) healthReminderSettings.value = loadSettings()
  }

  const stopWatching = watch(healthReminderSettings, () => {
    scheduleStarted = currentMinute()
    checkReminders()
  })
  const timer = window.setInterval(checkReminders, CHECK_INTERVAL_MS)
  window.addEventListener('storage', syncSettings)
  window.addEventListener('focus', checkReminders)
  document.addEventListener('visibilitychange', checkReminders)
  checkReminders()

  return () => {
    active = false
    stopWatching()
    window.clearInterval(timer)
    window.removeEventListener('storage', syncSettings)
    window.removeEventListener('focus', checkReminders)
    document.removeEventListener('visibilitychange', checkReminders)
  }
}
