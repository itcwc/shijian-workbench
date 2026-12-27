import { t } from '../i18n'
import { tasks, todayStr, displayText, commitTasks, type TaskColor, type Task } from './taskStore'
import { withImages } from './taskImages'

export type CaptureInsert = { image?: string; text: string }
export interface TaskDraft {
  id: string
  title: string
  content: string
  color: TaskColor
  existing: string[]
  images: string[]
}

export function beginDraft(task?: Task): TaskDraft {
  const text = task && displayText(task)
  return {
    id: task?.id ?? '', title: text?.title ?? '', content: text?.content ?? '',
    color: task?.color ?? 'info', existing: task?.screenshots?.slice() ?? [], images: [],
  }
}

export function appendToDraft(draft: TaskDraft, value: CaptureInsert) {
  if (value.image) draft.images.push(value.image)
  if (value.text) draft.content = [draft.content, value.text].filter(Boolean).join('\n\n')
}

export async function saveDraft(draft: TaskDraft) {
  const { id, color, content, existing } = draft
  const title = draft.title.trim()
  if (!id && !title) throw new Error(t('enterTitle'))
  await withImages(draft.images, ids => {
    const original = id ? tasks.value.find(item => item.id === id) : undefined
    if ((id && !original) || existing.some(key => !original?.screenshots?.includes(key))) throw new Error(t('taskChanged'))
    const current = original && displayText(original)
    const changed = !current || (title && title !== current.title) || content !== current.content
    const next: Task = original
      ? { ...original, color }
      : { id: 't_' + Date.now(), title, content, done: false, pinned: false, createdAt: todayStr(), color }
    if (changed) {
      next.title = title || current?.title || ''
      next.content = content
    }
    if (existing.length || ids.length) next.screenshots = existing.concat(ids)
    else delete next.screenshots
    commitTasks(original ? tasks.value.map(task => task.id === id ? next : task) : [next, ...tasks.value])
  })
}
