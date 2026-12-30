import { t } from '../i18n'
import { tasks, todayStr, displayText, commitTasks, type TaskColor, type Task } from './taskStore'
import { withImages } from './taskImages'

export type CaptureInsert = { image?: string; text: string }
export interface TaskDraft {
  id: string
  base: Pick<Task, 'title' | 'content'>
  title: string
  content: string
  color: TaskColor
  existing: string[]
  images: string[]
}

export function beginDraft(task?: Task): TaskDraft {
  const { title, content } = task ? displayText(task) : { title: '', content: '' }
  return {
    id: task?.id ?? '', base: { title, content }, title, content,
    color: task?.color ?? 'info', existing: task?.screenshots?.slice() ?? [], images: [],
  }
}

export function appendToDraft(draft: TaskDraft, value: CaptureInsert) {
  if (value.image) draft.images.push(value.image)
  if (value.text) draft.content = [draft.content, value.text].filter(Boolean).join('\n\n')
}

export class TaskChangedError extends Error {
  constructor() { super(t('taskChanged')) }
}

// A desktop card can change the same task while its workbench dialog is open.
function mergeField(base: string, edited: string, current: string) {
  if (edited === base) return current
  if (current !== base && current !== edited) throw new TaskChangedError()
  return edited
}

export async function saveDraft(draft: TaskDraft) {
  const { id, base, color, content, existing } = draft
  const title = draft.title === base.title ? base.title : draft.title.trim()
  if (!id && !title) throw new Error(t('enterTitle'))
  await withImages(draft.images, ids => {
    const original = id ? tasks.value.find(item => item.id === id) : undefined
    if ((id && !original) || existing.some(key => !original?.screenshots?.includes(key))) throw new TaskChangedError()
    const next: Task = original
      ? { ...original, color }
      : { id: 't_' + Date.now(), title, content, done: false, pinned: false, createdAt: todayStr(), color }
    if (original) {
      const current = displayText(original)
      const mergedTitle = mergeField(base.title, title || base.title, current.title)
      const mergedContent = mergeField(base.content, content, current.content)
      if (mergedTitle !== current.title || mergedContent !== current.content) {
        next.title = mergedTitle
        next.content = mergedContent
      }
    }
    if (existing.length || ids.length) next.screenshots = existing.concat(ids)
    else delete next.screenshots
    commitTasks(original ? tasks.value.map(task => task.id === id ? next : task) : [next, ...tasks.value])
  })
}
