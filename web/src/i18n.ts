import { ref, watch } from 'vue'
import { messages } from './messages'

export type Language = 'zh-CN' | 'en'
const preference = 'shijian.language'

function normalize(value: string | null): Language | undefined {
  if (value === 'zh' || value === 'zh-CN') return 'zh-CN'
  if (value === 'en') return 'en'
}

function initialLanguage(): Language {
  const requested = normalize(new URLSearchParams(location.search).get('lang'))
  if (requested) return requested
  try {
    const saved = normalize(localStorage.getItem(preference))
    if (saved) return saved
  } catch { /* A private window may disable storage. */ }
  // Setup seeds the first launch only. The watcher persists later changes.
  const installLocale = typeof window !== 'undefined' ? window.shijianDesktop?.installLocale : undefined
  return normalize(installLocale ?? null) ?? 'en'
}

export const language = ref<Language>(initialLanguage())

export function t(key: keyof typeof messages): string {
  return messages[key][language.value === 'en' ? 1 : 0]
}

export function countLabel(count: number, type: 'task' | 'day' | 'example' = 'task') {
  if (language.value === 'zh-CN') {
    return count + (type === 'task' ? ' 项任务' : type === 'day' ? ' 天' : ' 项示例')
  }
  return count + ' ' + type + (count === 1 ? '' : 's')
}

export function switchLanguage() {
  setLanguage(language.value === 'en' ? 'zh-CN' : 'en')
}

export function setLanguage(next: Language) {
  language.value = next
  const url = new URL(location.href)
  url.searchParams.set('lang', next)
  history.replaceState(history.state, '', url)
}

watch(language, (lang) => {
  document.documentElement.lang = lang
  document.title = t('appName')
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('appDescription'))
  try { localStorage.setItem(preference, lang) } catch { /* Keep the current tab usable. */ }
}, { immediate: true, flush: 'sync' })
