<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import en from 'element-plus/es/locale/lang/en'
import { ExternalLink, Scissors, X } from 'lucide-vue-next'
import { countLabel, language, switchLanguage, t } from './i18n'
import TaskBoard from './components/TaskBoard.vue'
import QuickCapture from './components/QuickCapture.vue'
import ReviewCalendar from './components/ReviewCalendar.vue'
import DataBackup from './components/DataBackup.vue'
import HealthReminders from './components/HealthReminders.vue'
import ThemeSettings from './components/ThemeSettings.vue'
import LanguageSettings from './components/LanguageSettings.vue'
import { startHealthReminderScheduler } from './data/healthReminders'
import { startDesktopCards } from './data/desktopCards'
import { desktop, startDesktopTools, bindings, desktopPreferences } from './data/desktopTools'
import { openRelease, startDesktopUpdates, updateNotice } from './data/desktopUpdates'

const FileTransfer = defineAsyncComponent(() => import('./components/FileTransfer.vue'))
const DesktopSettings = defineAsyncComponent(() => import('./components/DesktopSettings.vue'))
const CaptureDialog = defineAsyncComponent(() => import('./components/CaptureDialog.vue'))
const view = new URLSearchParams(location.search).get('view')
const invitation = view === 'transfer' && location.hash.startsWith('#join=')

// Menu identifiers are independent of the interface language.
const menus = [
  {
    label: 'workspace', icon: 'House',
    seconds: [
      { label: 'tasks', icon: 'List', thirds: ['all', 'active', 'done'] },
      { label: 'review', icon: 'TrendCharts', thirds: [] },
      { label: 'transfer', icon: 'Connection', thirds: [] },
    ],
  },
  {
    label: 'schedule', icon: 'Timer',
    seconds: [{ label: 'health', icon: 'Bell', thirds: [] }],
  },
  {
    label: 'settings', icon: 'Setting',
    seconds: [
      { label: 'general', icon: 'Tools', thirds: ['backup', 'appearance', 'language'] },
      ...(desktop ? [{ label: 'desktopTools', icon: 'Setting', thirds: [] } as const] : []),
    ],
  },
] as const

const activeFirst = ref(0)
const activeSecond = ref(view === 'transfer' ? 2 : view === 'review' ? 1 : 0)
const activeThird = ref(0)

/** 一级导航是否收缩为窄条（只保留图标），默认收起 */
const collapsed = ref(true)

const currentFirst = computed(() => menus[activeFirst.value])
const currentSecond = computed(() => currentFirst.value.seconds[activeSecond.value])
const currentThird = computed(() => currentSecond.value.thirds[activeThird.value])
const isTaskBoard = computed(() => currentSecond.value.label === 'tasks')
const isReview = computed(() => currentSecond.value.label === 'review')
const isTransfer = computed(() => currentSecond.value.label === 'transfer')
const isHealthReminders = computed(() => currentSecond.value.label === 'health')
const isDataBackup = computed(() => currentThird.value === 'backup')
const isThemeSettings = computed(() => currentThird.value === 'appearance')
const isLanguageSettings = computed(() => currentThird.value === 'language')

const board = ref<InstanceType<typeof TaskBoard>>()
const capture = ref<DesktopCapture>()
const stop: Array<() => void> = []
onMounted(() => {
  if (invitation) return
  stop.push(startHealthReminderScheduler())
  if (!desktop) return
  stop.push(
    desktop.onCapture(value => { capture.value = value }),
    desktop.onCaptureError(() => ElMessage.error(t('captureFailed'))),
    startDesktopCards(async id => {
      if (board.value?.hasDraft || capture.value || document.querySelector('.el-overlay:not([style*="display: none"])')) {
        ElMessage.warning(t('finishDraft'))
        return
      }
      selectFirst(0)
      await nextTick()
      board.value?.editTask(id)
    }),
    startDesktopTools(),
    startDesktopUpdates(),
  )
})
onBeforeUnmount(() => stop.forEach(fn => fn()))

function clearCapture() {
  capture.value = undefined
  desktop?.clearCapture()
}

type TaskFilter = 'all' | 'active' | 'done'
/** 任务管理三级页签与看板筛选一一对应 */
const TASK_FILTERS: TaskFilter[] = ['all', 'active', 'done']
const taskFilter = computed<TaskFilter>(() => TASK_FILTERS[activeThird.value] ?? 'all')
/** 当前三级分类下的任务数，由看板同步上来 */
const taskCount = ref(0)

/** 切换一级导航时，重置二级、三级到第一项 */
function selectFirst(index: number) {
  activeFirst.value = index
  activeSecond.value = 0
  activeThird.value = 0
}

/** 切换二级导航时，重置三级到第一项 */
function selectSecond(index: number) {
  activeSecond.value = index
  activeThird.value = 0
}
</script>

<template>
  <el-config-provider :locale="language === 'en' ? en : zhCn">
  <FileTransfer v-if="invitation" guest />
  <div v-else class="layout" :class="{ 'is-collapsed': collapsed, 'is-review': isReview }">
    <!-- 最左：一级导航（可收缩/展开） -->
    <aside class="nav-first">
      <div class="brand" :title="t('appName')">
        <span class="shijian-mark" aria-hidden="true">事</span>
        <span class="brand-name" v-show="!collapsed">{{ t('appName') }}</span>
      </div>

      <nav class="first-menu">
        <el-tooltip
          v-for="(first, fi) in menus"
          :key="first.label"
          :content="t(first.label)"
          placement="right"
          :disabled="!collapsed"
        >
          <button
            class="first-item"
            :class="{ active: fi === activeFirst }"
            :aria-label="t(first.label)"
            @click="selectFirst(fi)"
          >
            <el-icon class="first-icon"><component :is="first.icon" /></el-icon>
            <span class="first-label" v-show="!collapsed">{{ t(first.label) }}</span>
          </button>
        </el-tooltip>
      </nav>

      <div class="first-foot">
        <button class="collapse-btn" @click="collapsed = !collapsed" :title="t(collapsed ? 'expand' : 'collapse')">
          <el-icon><component :is="collapsed ? 'Expand' : 'Fold'" /></el-icon>
          <span class="collapse-label" v-show="!collapsed">{{ t('collapse') }}</span>
        </button>
      </div>
    </aside>

    <!-- 中间：二级导航 -->
    <aside class="nav-second">
      <div class="second-title">{{ t(currentFirst.label) }}</div>
      <nav class="second-menu">
        <button
          v-for="(second, si) in currentFirst.seconds"
          :key="second.label"
          class="second-item"
          :class="{ active: si === activeSecond }"
          @click="selectSecond(si)"
        >
          <el-icon><component :is="second.icon" /></el-icon>
          <span>{{ t(second.label) }}</span>
        </button>
      </nav>
    </aside>

    <!-- 右侧：内容区（三级） -->
    <main class="content">
      <header class="topbar">
        <el-breadcrumb separator="/" class="crumb">
          <el-breadcrumb-item>{{ t(currentFirst.label) }}</el-breadcrumb-item>
          <el-breadcrumb-item>{{ t(currentSecond.label) }}</el-breadcrumb-item>
          <el-breadcrumb-item v-if="currentThird">{{ t(currentThird) }}</el-breadcrumb-item>
        </el-breadcrumb>
        <button v-if="desktop" class="screen-tool" @click="desktop.runTool('capture')"
          :aria-label="t('screenCapture')" :title="t('screenCapture') + (bindings.capture ? ' · ' + desktopPreferences.capture : '')">
          <Scissors :size="16" /><span>{{ t('screenCapture') }}</span>
        </button>
        <a
          class="website-link"
          :href="language === 'en' ? 'https://itcwc.github.io/shijian-workbench/' : 'https://itcwc.github.io/shijian-workbench/zh/'"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="t('visitWebsite')"
          :title="t('visitWebsite')"
        >
          <span>{{ t('website') }}</span>
          <ExternalLink :size="14" :stroke-width="1.7" aria-hidden="true" />
        </a>
        <button class="language-switch" :lang="language === 'en' ? 'zh-CN' : 'en'" @click="switchLanguage">
          {{ language === 'en' ? '中文' : 'English' }}
        </button>
      </header>

      <div v-if="updateNotice" class="update-notice" role="status">
        <span>{{ t('updateAvailable') }} v{{ updateNotice }}</span>
        <el-button link type="primary" @click="openRelease">{{ t('updateDownload') }}<ExternalLink :size="13" /></el-button>
        <button class="dismiss" :aria-label="t('dismissUpdate')" @click="updateNotice = undefined"><X :size="16" /></button>
      </div>

      <!-- 内容版面：三级页签 + 对应内容 -->
      <section class="content-body">
        <div v-if="currentSecond.thirds.length" class="third-tabs" :class="{ 'task-tabs': isTaskBoard }">
          <button
            v-for="(third, ti) in currentSecond.thirds"
            :key="third"
            class="third-tab"
            :class="{ active: ti === activeThird }"
            @click="activeThird = ti"
          >
            <el-text>{{ t(third) }}</el-text>
          </button>
          <span v-if="isTaskBoard" class="tab-count">{{ countLabel(taskCount) }}</span>
        </div>

        <TaskBoard
          ref="board"
          v-if="isTaskBoard"
          :filter="taskFilter"
          @count-change="taskCount = $event"
        />
        <ReviewCalendar v-else-if="isReview" />
        <HealthReminders v-else-if="isHealthReminders" />
        <DataBackup v-else-if="isDataBackup" />
        <ThemeSettings v-else-if="isThemeSettings" />
        <LanguageSettings v-else-if="isLanguageSettings" />
        <DesktopSettings v-else-if="desktop && currentSecond.label === 'desktopTools'" />
        <KeepAlive>
          <FileTransfer v-if="isTransfer" />
        </KeepAlive>
      </section>
    </main>

    <!-- 互传页留出完整的收发操作区 -->
    <QuickCapture v-if="!isTransfer" />
    <CaptureDialog v-if="desktop && capture" :capture="capture" :draft="board?.hasDraft"
      @insert-draft="board?.appendCapture($event)" @close="clearCapture" />
  </div>
  </el-config-provider>
</template>
