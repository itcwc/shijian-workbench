import { language, t } from '../i18n'
import { ref, watch } from 'vue'
import { removeImages, validImageIds } from './taskImages'

/** 任务数据层：只做任务记录（标题 + 内容 + 完成），localStorage 持久化 */

export interface Task {
  id: string
  screenshots?: string[]
  title: string
  /** 任务内容 / 摘要详情 */
  content: string
  done: boolean
  /** 标记完成时的本地日期，格式为 YYYY-MM-DD */
  completedOn?: string
  /** 图钉固定：固定后不可拖动排序 */
  pinned: boolean
  /** 标题前的颜色圆点 */
  color: TaskColor
  createdAt: string
}

export const TASK_STORAGE_KEY = 'wb_taskboard_v1'
const CALENDAR_EXAMPLES_KEY = 'wb_calendar_examples_v1'

/** 任务颜色：使用 Element Plus 语义色 */
export type TaskColor = 'success' | 'warning' | 'danger' | 'primary' | 'info'
export const TASK_COLORS: { name: TaskColor; hex: string; label: string; shortLabel: string }[] = [
  { name: 'success', hex: '#67C23A', get label() { return t('green') }, get shortLabel() { return this.label } },
  { name: 'warning', hex: '#E6A23C', get label() { return t('orange') }, get shortLabel() { return this.label } },
  { name: 'danger', hex: '#F56C6C', get label() { return t('red') }, get shortLabel() { return this.label } },
  { name: 'primary', hex: '#409EFF', get label() { return t('blue') }, get shortLabel() { return this.label } },
  { name: 'info', hex: '#909399', get label() { return t('gray') }, get shortLabel() { return this.label } },
]

export function isTaskColor(value: unknown): value is TaskColor {
  return TASK_COLORS.some((color) => color.name === value)
}

export function colorHex(name: TaskColor): string {
  return TASK_COLORS.find((c) => c.name === name)?.hex ?? '#909399'
}

export function pad(n: number) {
  return String(n).padStart(2, '0')
}
export function fmt(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export function todayStr() {
  return fmt(new Date())
}

type TaskText = Pick<Task, 'title' | 'content'>
const examples: Record<string, [TaskText, TaskText]> = {
  t1: [
    { title: '把 Q3 增长方案的结论页写完', content: '结论页分三块：\n1. 核心指标达成情况\n2. 增长驱动因素分析\n3. 下一步建议\n\n6 月渠道口径数据找数据组确认。' },
    { title: 'Finish the Q3 growth report', content: 'Summarize the quarter in three parts:\n1. Results against targets\n2. What drove growth\n3. Recommended next steps\n\nCheck the June figures with the data team.' },
  ],
  t2: [
    { title: '和设计过一遍首页改版稿', content: '' },
    { title: 'Review the homepage design', content: '' },
  ],
  t3: [
    { title: '整理下半年个人学习清单', content: '方向：前端工程化、数据可视化、英语。' },
    { title: 'Plan my next courses', content: 'Topics to explore: web development, data visualization and English.' },
  ],
  t4: [
    { title: '预约体检', content: '' },
    { title: 'Book a checkup', content: '' },
  ],
  t5: [
    { title: '周会材料发群里', content: '' },
    { title: 'Share the weekly brief', content: '' },
  ],
  calendar_demo_1: [
    { title: '【示例】整理复盘笔记', content: '记录本月的关键进展和下月要改进的一件事。' },
    { title: '[Example] Write a monthly review', content: 'Note the biggest win this month and one change for next month.' },
  ],
  calendar_demo_2: [
    { title: '【示例】发出项目更新', content: '同步当前进度、待确认事项和下一步安排。' },
    { title: '[Example] Send a project update', content: 'Share progress, open questions and next steps.' },
  ],
  calendar_demo_3: [
    { title: '【示例】修复表单校验问题', content: '检查空值提交和错误提示，验证修复结果。' },
    { title: '[Example] Fix form validation', content: 'Check empty submissions and error messages, then test the fix.' },
  ],
  calendar_demo_4: [
    { title: '【示例】核对活动物料', content: '逐项检查文案、配图和发布链接。' },
    { title: '[Example] Review campaign assets', content: 'Check the copy, images and links before launch.' },
  ],
  calendar_demo_5: [
    { title: '【示例】归档会议纪要', content: '整理决议和待办，按主题归档。' },
    { title: '[Example] File meeting notes', content: 'Sort decisions and next steps by topic.' },
  ],
  calendar_demo_6: [
    { title: '【示例】更新项目清单', content: '补齐负责人、交付物和当前状态。' },
    { title: '[Example] Update the project list', content: 'Check owners, deliverables and current status.' },
  ],
}

function exampleText(id: string) {
  return examples[id][language.value === 'en' ? 1 : 0]
}

// Translate only untouched built-in text. Never rewrite stored or edited tasks on a language change.
export function displayText(task: Task): TaskText {
  const original = Object.prototype.hasOwnProperty.call(examples, task.id) && examples[task.id]
  return original && original.some(({ title, content }) => title === task.title && content === task.content)
    ? exampleText(task.id) : task
}

export function seedTasks(): Task[] {
  const today = todayStr()
  const colors: TaskColor[] = ['danger', 'warning', 'success', 'info', 'info']
  return colors.map((color, index) => {
    const id = 't' + (index + 1)
    const done = id === 't5'
    return { id, ...exampleText(id), done, completedOn: done ? today : undefined, pinned: false, color, createdAt: today }
  })
}

/** 读取任务：兼容旧版字段（priority/due/project/postponed 直接丢弃），空数组不复活种子 */
export function loadTasks(): Task[] {
  try {
    const raw = localStorage.getItem(TASK_STORAGE_KEY)
    if (raw) {
      const data = JSON.parse(raw)
      if (Array.isArray(data)) {
        return data.map(
          (d: Partial<Task> & { id?: string }): Task => ({
            id: d.id ?? `t_${Date.now()}`,
            title: d.title ?? '',
            content: d.content ?? '',
            ...(validImageIds(d.screenshots) && { screenshots: d.screenshots }),
            done: !!d.done,
            completedOn: d.done && typeof d.completedOn === 'string' ? d.completedOn : undefined,
            pinned: !!d.pinned,
            color: isTaskColor(d.color) ? d.color : 'info',
            createdAt: d.createdAt ?? todayStr(),
          }),
        )
      }
    }
  } catch {
    /* ignore */
  }
  return seedTasks()
}

function calendarExamples(): Task[] {
  const today = new Date()
  const entries: [number, TaskColor][] = [
    [0, 'primary'], [0, 'success'], [0, 'danger'], [2, 'warning'], [5, 'info'], [8, 'primary'],
  ]
  return entries.map(([daysAgo, color], index) => {
    const id = 'calendar_demo_' + (index + 1)
    const day = Math.max(1, today.getDate() - daysAgo)
    const completedOn = fmt(new Date(today.getFullYear(), today.getMonth(), day))
    return {
      id,
      ...exampleText(id),
      done: true,
      completedOn,
      pinned: false,
      color,
      createdAt: completedOn,
    }
  })
}

function loadInitialTasks(): Task[] {
  let initialTasks = loadTasks()
  try {
    if (localStorage.getItem(CALENDAR_EXAMPLES_KEY)) return initialTasks

    const existingIds = new Set(initialTasks.map((task) => task.id))
    const examples = calendarExamples().filter((task) => !existingIds.has(task.id))
    initialTasks = [...initialTasks, ...examples]
    saveTasks(initialTasks)
    localStorage.setItem(CALENDAR_EXAMPLES_KEY, '1')
  } catch {
    /* ignore */
  }
  return initialTasks
}

function saveTasks(items: Task[]) {
  localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(items))
}

/** 全局共享任务列表：任务看板与快捷创建入口共用，任何页面创建都会实时同步 */
export const tasks = ref<Task[]>(loadInitialTasks())
watch(
  tasks,
  (v) => {
    try {
      saveTasks(v)
    } catch {
      /* ignore */
    }
  },
  { deep: true },
)

export function commitTasks(items: Task[]) {
  saveTasks(items)
  const retained = new Set(items.flatMap(item => item.screenshots ?? []))
  const removed = tasks.value.flatMap(item => item.screenshots ?? []).filter(id => !retained.has(id))
  tasks.value = items
  if (removed.length) void removeImages(removed).catch(() => console.warn('Could not clean up unused screenshots'))
}

export function restoreTasks(restoredTasks: Task[]) {
  try {
    localStorage.setItem(CALENDAR_EXAMPLES_KEY, '1')
    commitTasks(restoredTasks)
  } catch {
    throw new Error(t('storageError'))
  }
}

export function toggleTaskDone(id: string) {
  const task = tasks.value.find((item) => item.id === id)
  if (!task) return

  task.completedOn = task.done ? undefined : todayStr()
  task.done = !task.done
}

/** 快捷创建任务（供快速添加框与全局浮动入口调用） */
export function addTask(title: string, content = '', color: TaskColor = 'info') {
  const t = title.trim()
  if (!t) return
  tasks.value.unshift({
    id: `t_${Date.now()}`,
    title: t,
    content,
    done: false,
    pinned: false,
    color,
    createdAt: todayStr(),
  })
}
