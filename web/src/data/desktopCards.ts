import { ref, watchEffect } from 'vue'
import { language, type Language } from '../i18n'
import { commitTasks, displayText, isTaskColor, TASK_COLORS, tasks, toggleTaskDone, type TaskColor } from './taskStore'
import { beginDraft, saveDraft } from './taskEditor'
import { workbenchTheme, type WorkbenchTheme } from './theme'

interface Placement {
  id: string
  top?: boolean
  bounds?: { x: number; y: number; width: number; height: number }
}

interface Card extends Placement {
  title: string
  content: string
  color: TaskColor
  done: boolean
}

type SaveResult =
  | { ok: true; value: string }
  | { ok: false; reason: 'conflict'; value: string }
  | { ok: false; reason: 'failed' }

export type CardPayload =
  | { type: 'state'; language: Language; theme: WorkbenchTheme; colors: { name: TaskColor; hex: string; label: string }[]; cards: Card[]; focus?: string }
  | { type: 'result'; request: string; ok: boolean }
  | { type: 'saved'; request: string; result: SaveResult }

export type CardAction =
  | { type: 'edit' | 'done' | 'close'; id: string }
  | { type: 'placement'; placement: Placement }
  | { type: 'create'; request: string; title: string; content: string; color: TaskColor; desktop: boolean }
  | { type: 'save'; request: string; id: string; field: 'title' | 'content'; base: string; value: string; expiresAt: number }

const key = 'shijian.desktop.cards'
const active = ref<string[]>([])
// Layout changes do not need to trigger another IPC round trip.
const placements = new Map<string, Placement>()

function remember() {
  try {
    localStorage.setItem(key, JSON.stringify(active.value.map(id => placements.get(id) ?? { id })))
  } catch { /* Cards remain usable for the lifetime of the app. */ }
}

// Keep the task store in this renderer. A child only receives the card it displays.
function sync(focus?: string) {
  const cards: Card[] = []
  if (active.value.length) {
    const byId = new Map(tasks.value.map(task => [task.id, task]))
    for (const id of active.value) {
      const task = byId.get(id)
      if (!task) {
        placements.delete(id)
        continue
      }
      const { title, content } = displayText(task)
      cards.push({ ...placements.get(id), id, title, content, color: task.color, done: task.done })
    }
    if (cards.length !== active.value.length) {
      active.value = cards.map(card => card.id)
      remember()
    }
  }
  window.shijianDesktop?.syncCards({
    type: 'state', language: language.value, theme: workbenchTheme.value, focus, cards,
    colors: TASK_COLORS.map(({ name, hex, label }) => ({ name, hex, label })),
  })
}

export function showDesktopCard(id: string) {
  if (!window.shijianDesktop || !tasks.value.some(task => task.id === id)) return
  if (!active.value.includes(id)) {
    active.value.push(id)
    remember()
  }
  sync(id)
}

async function create(action: Extract<CardAction, { type: 'create' }>) {
  if (!action.title.trim() || !isTaskColor(action.color)) return false
  try {
    await saveDraft({ ...beginDraft(), title: action.title, content: action.content.trim(), color: action.color })
  } catch {
    // Keep the draft in the quick window if the workspace couldn't save it.
    return false
  }
  if (action.desktop) showDesktopCard(tasks.value[0].id)
  return true
}

function save({ id, field, base, value, expiresAt }: Extract<CardAction, { type: 'save' }>): SaveResult {
  const task = tasks.value.find(item => item.id === id)
  if (!task || !active.value.includes(id) || Date.now() >= expiresAt) return { ok: false, reason: 'failed' }
  const text = displayText(task)
  if (text[field] === value) return { ok: true, value }
  if (text[field] !== base) return { ok: false, reason: 'conflict', value: text[field] }
  try {
    // Apply a single field to the latest task, keeping localized sample text and screenshots.
    const updated = { ...task, title: text.title, content: text.content, [field]: value }
    commitTasks(tasks.value.map(item => item === task ? updated : item))
    return { ok: true, value }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

export function startDesktopCards(onEdit: (id: string) => void): () => void {
  const desktop = window.shijianDesktop
  if (!desktop) return () => {}
  placements.clear()
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(saved)) {
      for (const item of saved) {
        if (typeof item?.id === 'string') placements.set(item.id, { id: item.id, bounds: item.bounds, top: item.top })
      }
    }
  } catch { /* Invalid layout data must not affect the workspace. */ }
  active.value = Array.from(placements.keys())
  const unsubscribe = desktop.onCardAction(async action => {
    switch (action.type) {
      case 'edit':
        onEdit(action.id)
        break
      case 'done':
        toggleTaskDone(action.id)
        break
      case 'placement':
        if (!active.value.includes(action.placement.id)) return
        placements.set(action.placement.id, action.placement)
        remember()
        break
      case 'close':
        active.value = active.value.filter(id => id !== action.id)
        placements.delete(action.id)
        remember()
        break
      case 'create':
        desktop.syncCards({ type: 'result', request: action.request, ok: await create(action) })
        break
      case 'save':
        desktop.syncCards({ type: 'saved', request: action.request, result: save(action) })
        break
    }
  })
  const stop = watchEffect(() => sync())
  return () => { stop(); unsubscribe() }
}
