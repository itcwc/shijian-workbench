import { t } from '../i18n'
import { fmt, isTaskColor, restoreTasks, type Task } from './taskStore'
import { isWorkbenchTheme, saveTheme, workbenchTheme, type WorkbenchTheme } from './theme'
import { loadImages, withImages, validImageIds, isScreenshot } from './taskImages'

const BACKUP_FORMAT = 'workbench-backup'
const IMAGE_VERSION = 2

interface TaskBackupData {
  tasks: Task[]
  theme?: WorkbenchTheme
  images?: Record<string, string>
}

export function serializeTaskBackup(tasks: Task[], images?: Record<string, string>): string {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: images ? IMAGE_VERSION : 1,
    exportedAt: new Date().toISOString(),
    theme: workbenchTheme.value,
    tasks,
    images,
  }, null, 2)
}

export async function exportWithImages(tasks: Task[]) {
  const snapshot = tasks.map(task => ({ ...task }))
  const ids = snapshot.flatMap(task => task.screenshots ?? [])
  if (!ids.length) return serializeTaskBackup(snapshot)
  const images = await loadImages(ids)
  if (ids.some(id => !images[id])) throw new Error(t('screenshotMissing'))
  return serializeTaskBackup(snapshot, images)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCompletionDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    fmt(new Date(`${value}T00:00:00`)) === value
}

function isBackupTask(value: unknown): value is Task {
  return isRecord(value) &&
    typeof value.id === 'string' && value.id.trim() !== '' &&
    typeof value.title === 'string' &&
    typeof value.content === 'string' &&
    (value.screenshots === undefined || validImageIds(value.screenshots)) &&
    typeof value.done === 'boolean' &&
    typeof value.pinned === 'boolean' &&
    isTaskColor(value.color) &&
    typeof value.createdAt === 'string' &&
    (value.completedOn === undefined || (value.done && isCompletionDate(value.completedOn)))
}

export function parseTaskBackup(json: string): TaskBackupData {
  let backup: unknown
  try {
    backup = JSON.parse(json)
  } catch {
    throw new Error(t('jsonError'))
  }

  if (!isRecord(backup) || backup.format !== BACKUP_FORMAT || !Array.isArray(backup.tasks)) {
    throw new Error(t('backupError'))
  }
  if (backup.version !== 1 && backup.version !== IMAGE_VERSION) {
    throw new Error(t('versionError'))
  }
  const items: unknown[] = backup.tasks
  if (!items.every(isBackupTask)) {
    throw new Error(t('fieldError'))
  }
  if (new Set(items.map((task) => task.id)).size !== items.length) {
    throw new Error(t('duplicateError'))
  }
  if (backup.theme !== undefined && !isWorkbenchTheme(backup.theme)) {
    throw new Error(t('backupThemeError'))
  }
  const ids = new Set(items.flatMap(task => task.screenshots ?? []))
  if (ids.size || backup.version === IMAGE_VERSION) {
    const images = backup.images
    if (backup.version !== IMAGE_VERSION || !isRecord(images) || Object.keys(images).length !== ids.size ||
      [...ids].some(id => !isScreenshot(images[id]))) throw new Error(t('fieldError'))
    return { tasks: items, theme: backup.theme, images: images as Record<string, string> }
  }
  return { tasks: items, theme: backup.theme }
}

export async function importWithImages(backup: TaskBackupData) {
  const images = backup.images
  if (!images) return restoreTaskBackup(backup)
  const entries = Object.entries(images)
  await withImages(entries.map(([, image]) => image), ids => {
    const mapping = new Map(entries.map(([old], index) => [old, ids[index]]))
    const tasks = backup.tasks.map(task => task.screenshots
      ? { ...task, screenshots: task.screenshots.map(id => mapping.get(id)!) }
      : task)
    restoreTaskBackup({ tasks, theme: backup.theme })
  })
}

export function restoreTaskBackup(backup: TaskBackupData) {
  const previousTheme = workbenchTheme.value
  const theme = backup.theme ?? previousTheme
  const themeChanged = theme !== previousTheme
  if (themeChanged) saveTheme(theme)

  try {
    restoreTasks(backup.tasks)
  } catch (error) {
    if (themeChanged) saveTheme(previousTheme)
    throw error
  }
}
