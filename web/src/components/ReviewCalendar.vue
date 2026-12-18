<script setup lang="ts">
import { countLabel, language, t } from '../i18n'
import { CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Layers, ListChecks } from 'lucide-vue-next'
import { computed, nextTick, ref } from 'vue'
import { colorHex, displayText, fmt, tasks, type Task, type TaskColor } from '../data/taskStore'
import TaskColorFilter from './TaskColorFilter.vue'

const selectedDate = ref(new Date())
const selectedColors = ref<TaskColor[]>([])
const showExamples = ref(false)
const calendarGrid = ref<HTMLDivElement>()
const weekdays = computed(() => language.value === 'en'
  ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  : ['一', '二', '三', '四', '五', '六', '日'])
const selectedKey = computed(() => fmt(selectedDate.value))
const monthKey = computed(() => selectedKey.value.slice(0, 7))
const formatDate = (options: Intl.DateTimeFormatOptions) =>
  computed(() => selectedDate.value.toLocaleDateString(language.value, options))
const monthLabel = formatDate({ year: 'numeric', month: 'long' })
const shortMonthLabel = formatDate({ year: 'numeric', month: 'short' })
const dayLabel = formatDate({ month: 'long', day: 'numeric' })
const weekdayLabel = formatDate({ weekday: 'long' })
function daySummary(real: number, examples: number) {
  const completed = language.value === 'en' ? real + ' completed' : real + ' 项完成'
  return completed + (examples ? ' · ' + countLabel(examples, 'example') : '')
}

function isExample(task: Task) {
  return /^calendar_demo_\d+$/.test(task.id) && (task.title.startsWith('【示例】') || task.title.startsWith('[Example] '))
}

function calendarTitle(task: Task) {
  const text = displayText(task)
  return text !== task && isExample(task) ? text.title.replace(/^(【示例】|\[Example\] )/, '') : text.title
}

const completedTasks = computed(() => tasks.value.filter((task) => task.done && task.completedOn))
const monthlyTasks = computed(() => completedTasks.value.filter((task) => task.completedOn!.startsWith(`${monthKey.value}-`)))
const monthlyRealTasks = computed(() => monthlyTasks.value.filter((task) => !isExample(task)))
const exampleCount = computed(() => monthlyTasks.value.filter(isExample).length)
const filteredTasks = computed(() => {
  const colors = new Set(selectedColors.value)
  return completedTasks.value.filter((task) => (!isExample(task) || showExamples.value) && (!colors.size || colors.has(task.color)))
})
const tasksByDate = computed(() => {
  const byDate = new Map<string, Task[]>()
  for (const task of filteredTasks.value) {
    const dayTasks = byDate.get(task.completedOn!) ?? []
    dayTasks.push(task)
    byDate.set(task.completedOn!, dayTasks)
  }
  return byDate
})
const monthlyStats = computed(() => {
  const colors = new Set(selectedColors.value)
  const realTasks = monthlyRealTasks.value.filter((task) => !colors.size || colors.has(task.color))
  const counts = new Map<string, number>()
  for (const task of realTasks) counts.set(task.completedOn!, (counts.get(task.completedOn!) ?? 0) + 1)
  return { completed: realTasks.length, days: counts.size, best: Math.max(0, ...counts.values()) }
})
const selectedTasks = computed(() => tasksByDate.value.get(selectedKey.value) ?? [])
const selectedRealCount = computed(() => selectedTasks.value.filter((task) => !isExample(task)).length)
const selectedExampleCount = computed(() => selectedTasks.value.filter(isExample).length)
const monthHasVisibleTasks = computed(() => [...tasksByDate.value.keys()].some((day) => day.startsWith(`${monthKey.value}-`)))
const emptyMonthMessage = computed(() => {
  if (monthHasVisibleTasks.value) return ''
  if (selectedColors.value.length) return t('noMonthMatch')
  return t('noMonth')
})
const emptyDayMessage = computed(() => {
  if (selectedColors.value.length) return t('noDayMatch')
  return selectedKey.value === fmt(new Date()) ? t('noToday') : t('noDay')
})
const calendarDays = computed(() => {
  const year = selectedDate.value.getFullYear()
  const month = selectedDate.value.getMonth()
  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cellCount = Math.ceil((startOffset + daysInMonth) / 7) * 7
  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(year, month, index - startOffset + 1)
    const key = fmt(date)
    const items = tasksByDate.value.get(key) ?? []
    const realCount = items.filter((task) => !isExample(task)).length
    const examples = items.length - realCount
    return {
      date, key, items, realCount,
      isCurrentMonth: date.getMonth() === month,
      isToday: key === fmt(new Date()),
      label: date.toLocaleDateString(language.value, { year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + daySummary(realCount, examples),
    }
  })
})

function changeMonth(offset: number) {
  const current = selectedDate.value
  const lastDay = new Date(current.getFullYear(), current.getMonth() + offset + 1, 0).getDate()
  selectedDate.value = new Date(current.getFullYear(), current.getMonth() + offset, Math.min(current.getDate(), lastDay))
}

function changeDay(offset: number) {
  const current = selectedDate.value
  selectedDate.value = new Date(current.getFullYear(), current.getMonth(), current.getDate() + offset)
}

async function moveCalendarFocus(event: KeyboardEvent) {
  const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
  const offset = offsets[event.key]
  if (offset === undefined) return
  event.preventDefault()
  changeDay(offset)
  await nextTick()
  calendarGrid.value?.querySelector<HTMLButtonElement>(`[data-date="${selectedKey.value}"]`)?.focus()
}
</script>

<template>
  <el-scrollbar class="review-scrollbar" :aria-label="t('reviewScroll')" tabindex="0">
    <section class="review-calendar" :aria-label="t('monthly')">
      <header class="review-heading">
        <div>
          <el-text tag="h1" size="large">{{ t('reviewTitle') }}</el-text>
          <el-text tag="p" size="small" type="info">{{ t('reviewSubtitle') }}</el-text>
        </div>
        <el-text class="review-local" size="small" type="info">
          <span />{{ t('localTasks') }}
        </el-text>
      </header>

      <div class="review-toolbar">
        <div class="month-navigation">
          <el-text tag="h2" size="large">
            <span class="month-full">{{ monthLabel }}</span>
            <span class="month-short">{{ shortMonthLabel }}</span>
          </el-text>
          <el-button-group>
            <el-button :icon="ChevronLeft" size="small" :aria-label="t('prevMonth')" @click="changeMonth(-1)" />
            <el-button :icon="ChevronRight" size="small" :aria-label="t('nextMonth')" @click="changeMonth(1)" />
          </el-button-group>
          <el-button size="small" @click="selectedDate = new Date()">{{ t('today') }}</el-button>
        </div>
        <TaskColorFilter v-model="selectedColors" :items="monthlyRealTasks" size="small" :placeholder="t('allColors')" />
      </div>

      <div class="review-summary" :aria-label="t('monthlyTotals')" aria-live="polite">
        <div class="summary-item summary-item--primary">
          <span class="summary-icon"><CheckCheck :size="19" /></span>
          <el-statistic :title="t('total')" :value="monthlyStats.completed">
            <template #suffix><el-text size="small" type="info">{{ language === 'en' ? (monthlyStats.completed === 1 ? 'task' : 'tasks') : '项任务' }}</el-text></template>
          </el-statistic>
        </div>
        <div class="summary-item summary-item--success">
          <span class="summary-icon"><CalendarDays :size="19" /></span>
          <el-statistic :title="t('days')" :value="monthlyStats.days">
            <template #suffix><el-text size="small" type="info">{{ language === 'en' ? (monthlyStats.days === 1 ? 'day' : 'days') : '天' }}</el-text></template>
          </el-statistic>
        </div>
        <div class="summary-item summary-item--warning">
          <span class="summary-icon"><Layers :size="19" /></span>
          <el-statistic :title="t('best')" :value="monthlyStats.best">
            <template #suffix><el-text size="small" type="info">{{ language === 'en' ? (monthlyStats.best === 1 ? 'task' : 'tasks') : '项任务' }}</el-text></template>
          </el-statistic>
        </div>
      </div>

      <div class="review-context">
        <el-text size="small" type="info">{{ selectedColors.length ? t('filtered') : '' }}{{ t('realOnly') }}</el-text>
        <div v-if="exampleCount || showExamples" class="example-switch">
          <el-text size="small" type="info">{{ t('examples') }}<span v-if="exampleCount"> ({{ exampleCount }})</span></el-text>
          <el-switch v-model="showExamples" size="small" :aria-label="t('examplesHint')" />
        </div>
      </div>

      <div class="review-layout">
        <section class="calendar-panel" :aria-label="t('calendar')">
          <div class="panel-heading">
            <el-text tag="h3">{{ t('calendar') }}</el-text>
            <el-text size="small" type="info">{{ t('selectDay') }}</el-text>
          </div>
          <el-text v-if="emptyMonthMessage" tag="p" size="small" class="month-notice" role="status">{{ emptyMonthMessage }}</el-text>
          <div class="calendar-weekdays" aria-hidden="true">
            <el-text v-for="weekday in weekdays" :key="weekday" size="small" type="info">{{ weekday }}</el-text>
          </div>
          <div ref="calendarGrid" class="calendar-grid" @keydown="moveCalendarFocus">
            <button
              v-for="day in calendarDays"
              :key="day.key"
              type="button"
              class="calendar-day"
              :class="{ 'is-other-month': !day.isCurrentMonth, 'is-today': day.isToday, 'is-selected': day.key === selectedKey, 'has-records': day.realCount > 0 }"
              :data-date="day.key"
              :aria-label="day.label"
              :aria-current="day.isToday ? 'date' : undefined"
              :aria-pressed="day.key === selectedKey"
              :tabindex="day.key === selectedKey ? 0 : -1"
              @click="selectedDate = day.date"
            >
              <span class="day-top">
                <el-text tag="time" :datetime="day.key" size="small" :type="day.isToday ? 'primary' : !day.isCurrentMonth ? 'info' : undefined">{{ day.date.getDate() }}</el-text>
                <el-text v-if="day.isToday" class="today-label" size="small" type="primary">{{ t('shortToday') }}</el-text>
              </span>
              <span v-if="day.isCurrentMonth && day.items.length" class="day-records">
                <span v-for="task in day.items.slice(0, 2)" :key="task.id" class="day-task">
                  <span class="task-dot" :style="{ backgroundColor: colorHex(task.color) }" />
                  <el-text size="small" truncated>{{ calendarTitle(task) }}</el-text>
                </span>
                <el-text v-if="day.items.length > 2" class="day-more" size="small" type="info">{{ language === 'en' ? `+${day.items.length - 2} more` : `另有 ${day.items.length - 2} 项` }}</el-text>
              </span>
              <el-text v-if="day.isCurrentMonth && day.items.length" class="day-mobile-count" size="small" type="info">
                <span v-if="day.realCount">{{ day.realCount }}</span>
                <span v-if="day.items.length > day.realCount" class="example-dot" aria-hidden="true" />
              </el-text>
            </button>
          </div>
          <div class="calendar-footer">
            <span class="today-legend" /><el-text size="small" type="info">{{ t('today') }}</el-text>
            <span class="selected-legend" /><el-text size="small" type="info">{{ t('selected') }}</el-text>
            <span v-if="showExamples" class="example-legend"><span class="example-dot" />{{ t('example') }}</span>
            <el-text class="calendar-help" size="small" type="info">{{ t('keyboard') }}</el-text>
          </div>
        </section>

        <aside class="day-panel" aria-labelledby="selected-day-title">
          <div class="day-heading">
            <div>
              <el-text size="small" type="info">{{ t('dailyReview') }} · {{ weekdayLabel }}</el-text>
              <div class="day-title">
                <el-text id="selected-day-title" tag="h3" size="large">{{ dayLabel }}</el-text>
                <el-tag v-if="selectedKey === fmt(new Date())" size="small" type="primary">{{ t('today') }}</el-tag>
              </div>
            </div>
            <el-button-group>
              <el-button :icon="ChevronLeft" size="small" :aria-label="t('prevDay')" @click="changeDay(-1)" />
              <el-button :icon="ChevronRight" size="small" :aria-label="t('nextDay')" @click="changeDay(1)" />
            </el-button-group>
          </div>
          <div class="day-count" aria-live="polite">
            <CheckCheck :size="15" />
            <el-text size="small" type="info">{{ daySummary(selectedRealCount, selectedExampleCount) }}</el-text>
          </div>
          <ul v-if="selectedTasks.length" class="completed-list">
            <li v-for="task in selectedTasks" :key="task.id" class="completed-task">
              <span class="task-check" :style="{ color: colorHex(task.color) }"><CheckCheck :size="17" /></span>
              <div class="task-body">
                <el-text tag="h4">{{ calendarTitle(task) }}</el-text>
                <el-text v-if="isExample(task)" class="example-tag" size="small" type="info">{{ t('exampleTag') }}</el-text>
                <details v-if="task.content" class="task-details">
                  <summary><el-text size="small" type="info">{{ t('detail') }}</el-text></summary>
                  <el-scrollbar class="task-detail-scrollbar" max-height="280px" :aria-label="t('taskNotes')" tabindex="0">
                    <el-text tag="p" class="task-content">{{ displayText(task).content }}</el-text>
                  </el-scrollbar>
                </details>
              </div>
            </li>
          </ul>
          <div v-else class="day-empty" role="status">
            <span class="empty-icon"><ListChecks :size="25" :stroke-width="1.5" /></span>
            <el-text tag="h4">{{ selectedColors.length ? t('noRecords') : t('emptyDay') }}</el-text>
            <el-text tag="p" size="small" type="info">{{ emptyDayMessage }}</el-text>
            <el-button v-if="selectedColors.length" size="small" plain @click="selectedColors = []">{{ t('clearColors') }}</el-button>
          </div>
          <el-text tag="p" class="day-footnote" size="small" type="info">{{ t('completedHint') }}</el-text>
        </aside>
      </div>
    </section>
  </el-scrollbar>
</template>

<style scoped>
.review-scrollbar {
  flex: 1;
  min-height: 0;
}

.review-calendar {
  container-type: inline-size;
  min-width: 0;
  padding-inline-end: 12px;
}

.review-heading,
.review-toolbar,
.month-navigation,
.review-context,
.panel-heading,
.day-heading,
.day-title,
.day-count,
.calendar-footer,
.example-switch,
.review-local {
  display: flex;
  align-items: center;
}

.review-heading {
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 26px;
}

.review-heading h1,
.month-navigation h2,
.panel-heading h3,
.day-title h3,
.task-body h4,
.day-empty h4 {
  font-weight: var(--el-font-weight-primary);
}

.review-heading p {
  margin-top: 6px;
}

.review-local {
  gap: 7px;
  white-space: nowrap;
}

.review-local > span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-primary);
}

.review-toolbar {
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.month-navigation {
  flex-wrap: wrap;
  gap: 12px;
}

.month-navigation h2 {
  white-space: nowrap;
}

.month-short {
  display: none;
}

.month-navigation .el-button-group + .el-button {
  margin-left: 0;
}

.calendar-day:focus-visible,
.task-details summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -3px;
}

.review-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 21px 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
}

.summary-item {
  --summary-color: var(--el-color-primary);
  --summary-background: var(--el-color-primary-light-9);
  display: flex;
  align-items: center;
  gap: 13px;
  min-width: 0;
  padding: 0 24px;
}

.summary-item + .summary-item {
  border-left: 1px solid var(--el-border-color-lighter);
}

.summary-item--success {
  --summary-color: var(--el-color-success);
  --summary-background: var(--el-color-success-light-9);
}

.summary-item--warning {
  --summary-color: var(--el-color-warning);
  --summary-background: var(--el-color-warning-light-9);
}

.summary-item :deep(.el-statistic) {
  --el-statistic-title-color: var(--summary-color);
  --el-statistic-content-color: var(--summary-color);
}

.summary-icon {
  display: grid;
  place-items: center;
  flex: 0 0 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--summary-background);
  color: var(--summary-color);
}

.review-context {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  min-height: 43px;
  padding-block: 6px;
}

.example-switch {
  flex-shrink: 0;
  gap: 8px;
}

.review-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 310px;
  align-items: start;
  gap: 18px;
  padding-bottom: 24px;
}

.calendar-panel,
.day-panel {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
}

.panel-heading {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 19px 20px 12px;
}

.month-notice {
  display: block;
  margin: 0 16px 10px;
  padding: 9px 11px;
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.calendar-weekdays,
.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  margin: 0 12px;
}

.calendar-weekdays {
  padding: 8px 0 10px;
  text-align: center;
}

.calendar-grid {
  border-top: 1px solid var(--el-border-color-lighter);
  border-left: 1px solid var(--el-border-color-lighter);
}

.calendar-day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  min-height: 92px;
  padding: 9px 7px;
  border: 0;
  border-right: 1px solid var(--el-border-color-lighter);
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: transparent;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.calendar-day:hover {
  background: var(--el-fill-color-light);
}

.calendar-day.has-records {
  background: var(--el-fill-color-extra-light);
}

.calendar-day.is-selected {
  background: var(--el-color-primary-light-9);
  box-shadow: inset 0 0 0 1px var(--el-color-primary-light-5);
}

.calendar-day.is-other-month {
  background: var(--el-fill-color-lighter);
}

.day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 24px;
}

.day-top time {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
}

.is-today .day-top time {
  border: 1px solid var(--el-color-primary);
  border-radius: 6px;
}

.day-records {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 7px;
}

.day-task {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.task-dot {
  flex: 0 0 5px;
  height: 5px;
  border-radius: 50%;
}

.day-task .el-text {
  flex: 1;
  min-width: 0;
}

.day-more {
  align-self: start;
  padding-left: 10px;
}

.day-mobile-count,
.example-legend {
  display: none;
}

.calendar-footer {
  gap: 6px;
  padding: 14px 17px;
}

.today-legend,
.selected-legend {
  width: 10px;
  height: 10px;
  border: 1px solid var(--el-color-primary);
  border-radius: 3px;
}

.selected-legend {
  margin-left: 10px;
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.calendar-help {
  margin-left: auto;
}

.day-heading {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 21px 20px 15px;
}

.day-title {
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 7px;
}

.day-count {
  gap: 7px;
  margin: 0 20px;
  padding-bottom: 15px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.day-count > svg {
  flex-shrink: 0;
  color: var(--el-color-primary);
}

.completed-list {
  margin: 0;
  padding: 0 20px;
  list-style: none;
}

.completed-task {
  display: flex;
  align-items: start;
  gap: 10px;
  padding: 18px 0;
}

.completed-task + .completed-task {
  border-top: 1px solid var(--el-border-color-lighter);
}

.task-check {
  flex: 0 0 17px;
  padding-top: 2px;
}

.task-body {
  flex: 1;
  min-width: 0;
}

.task-body h4 {
  overflow-wrap: anywhere;
}

.example-tag {
  display: block;
  margin-top: 5px;
}

.task-details {
  margin-top: 8px;
}

.task-details summary {
  width: fit-content;
  padding: 2px 0;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}

.task-detail-scrollbar {
  margin-top: 8px;
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.task-content {
  display: block;
  padding: 10px 16px 10px 10px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.day-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 48px 24px;
  text-align: center;
}

.empty-icon {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  border-radius: 16px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-placeholder);
}

.day-empty h4 {
  margin-top: 17px;
}

.day-empty p {
  max-width: 230px;
  margin-top: 8px;
}

.day-empty .el-button {
  margin-top: 14px;
}

.day-footnote {
  display: block;
  padding: 14px 20px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-extra-light);
}

@container (max-width: 940px) {
  .review-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .day-empty {
    padding: 28px 24px;
  }

  .summary-item {
    padding: 0 18px;
  }

  .review-local {
    display: none;
  }
}

@container (max-width: 560px) {
  .review-heading {
    margin-bottom: 20px;
  }

  .review-toolbar {
    flex-wrap: wrap;
  }

  .month-navigation {
    gap: 8px;
  }

  .review-toolbar .task-color-filter {
    width: 124px;
  }

  .review-summary {
    padding: 16px 0;
    border-radius: 9px;
  }

  .summary-item {
    padding: 0 8px;
  }

  .summary-icon {
    display: none;
  }

  .example-switch {
    gap: 4px;
  }

  .calendar-panel,
  .day-panel {
    border-radius: 9px;
  }

  .panel-heading {
    padding: 16px 12px 10px;
  }

  .calendar-weekdays,
  .calendar-grid {
    margin-inline: 8px;
  }

  .calendar-day {
    min-height: 65px;
    padding: 6px 3px;
  }

  .day-top {
    justify-content: center;
  }

  .today-label,
  .day-records {
    display: none;
  }

  .day-mobile-count, .example-legend {
    display: flex;
    align-items: center;
    gap: 4px;
    justify-content: center;
  }

  .day-mobile-count {
    margin-top: 6px;
    min-height: 16px;
    flex-wrap: wrap;
  }

  .example-legend {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    margin-left: 6px;
  }

  .example-dot {
    width: 6px;
    height: 6px;
    background: var(--el-color-warning);
    border-radius: 50%;
  }

  .calendar-footer {
    padding: 12px;
    flex-wrap: wrap;
  }

  .calendar-help {
    display: none;
  }

  .month-notice {
    margin-inline: 9px;
  }

  .day-heading {
    padding: 18px 16px 14px;
  }

  .day-count {
    margin-inline: 16px;
  }

  .completed-list {
    padding-inline: 16px;
  }
}

@container (max-width: 270px) {
  .month-full { display: none; }
  .month-short { display: inline; font-size: 14px; }
  .month-navigation { gap: 6px; }
  .summary-item { padding-inline: 5px; }
}
</style>
