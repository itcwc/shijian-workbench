<script setup lang="ts">
import { language, t } from '../i18n'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import {
  browserNotificationStatus,
  desktopReminderStatus,
  HEALTH_REMINDERS,
  healthReminderSettings,
  saveHealthReminderSettings,
  showHealthNotification,
} from '../data/healthReminders'

const draft = reactive({
  water: { ...healthReminderSettings.value.water },
  walk: { ...healthReminderSettings.value.walk },
})
const desktop = window.shijianDesktop
const permission = ref(desktop ? 'unsupported' : browserNotificationStatus())
const requesting = ref(false)
const windowsCopy = computed(() => language.value === 'en' ? {
  title: 'Windows notifications',
  checking: 'Connecting to Windows notifications…',
  ready: 'Reminders continue when you minimize Shijian or send it to the tray.',
  failed: 'Could not send notifications. Check Windows notification settings and try the installed version of Shijian.',
  hint: 'Quitting Shijian stops reminders. Sleep can delay notifications and Do not disturb can hide banners.',
  sent: 'Test notification sent to Windows.',
} : {
  title: 'Windows 通知',
  checking: '正在连接 Windows 通知服务…',
  ready: '最小化窗口或收起到系统托盘后，事间仍会按时提醒。',
  failed: '无法发送通知。请检查 Windows 通知设置，或使用安装版事间后重试。',
  hint: '退出事间后提醒会停止。电脑休眠可能延迟提醒，勿扰模式可能隐藏通知横幅。',
  sent: '测试通知已发送给 Windows。',
})
const permissionLabels = computed(() => ({
  default: t('noPermission'),
  granted: t('granted'),
  denied: t('blocked'),
  unsupported: t('unsupported'),
}))

function refreshPermission() {
  permission.value = browserNotificationStatus()
}

if (!desktop) {
  onMounted(() => window.addEventListener('focus', refreshPermission))
  onBeforeUnmount(() => window.removeEventListener('focus', refreshPermission))
}

async function enableNotifications() {
  if (browserNotificationStatus() !== 'default') {
    refreshPermission()
    return
  }

  requesting.value = true
  try {
    permission.value = await Notification.requestPermission()
  } catch {
    ElMessage.error(t('permissionError'))
  } finally {
    requesting.value = false
  }
}

async function testNotification() {
  if (desktop) {
    requesting.value = true
    const ok = await desktop.testReminder().catch(() => false)
    requesting.value = false
    desktopReminderStatus.value = ok ? 'ready' : 'failed'
    if (ok) ElMessage.success(windowsCopy.value.sent)
    else ElMessage.error(windowsCopy.value.failed)
    return
  }
  refreshPermission()
  if (showHealthNotification(t('testTitle'), t('testMessage'))) {
    ElMessage.success(t('testSent'))
  } else {
    ElMessage.error(t('testError'))
  }
}

function saveSettings() {
  try {
    saveHealthReminderSettings(draft)
    ElMessage.success(t('saved'))
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('saveError'))
  }
}
</script>

<template>
  <section class="health-reminders" :aria-label="t('health')">
    <div class="notification-panel">
      <div v-if="desktop" class="notification-copy">
        <h2><el-text size="large">{{ windowsCopy.title }}</el-text></h2>
        <el-text tag="p" role="status" :type="desktopReminderStatus === 'failed' ? 'danger' : undefined">
          {{ windowsCopy[desktopReminderStatus] }}
        </el-text>
        <el-text tag="p" size="small">{{ windowsCopy.hint }}</el-text>
      </div>
      <div v-else class="notification-copy">
        <h2><el-text size="large">{{ t('notifications') }}</el-text></h2>
        <el-text tag="p" role="status">{{ permissionLabels[permission] }}</el-text>
        <el-text tag="p" size="small">{{ t('keepOpen') }}</el-text>
      </div>
      <el-button v-if="desktop" :loading="requesting" :disabled="desktopReminderStatus === 'checking'" @click="testNotification">
        {{ t('test') }}
      </el-button>
      <el-button v-else-if="permission === 'default'" type="primary" :loading="requesting" @click="enableNotifications">
        {{ t('enableNotifications') }}
      </el-button>
      <el-button v-else-if="permission === 'granted'" @click="testNotification">{{ t('test') }}</el-button>
    </div>

    <form class="reminder-form" @submit.prevent="saveSettings">
      <section
        v-for="reminder in HEALTH_REMINDERS"
        :key="reminder.id"
        class="reminder-card"
        :aria-labelledby="`${reminder.id}-reminder-title`"
      >
        <h2 :id="`${reminder.id}-reminder-title`"><el-text>{{ reminder.label }}</el-text></h2>

        <div class="reminder-fields">
          <div class="reminder-field">
            <el-text tag="label" :for="`${reminder.id}-start`" size="small">{{ t('start') }}</el-text>
            <el-time-picker
              :id="`${reminder.id}-start`"
              v-model="draft[reminder.id].start"
              class="reminder-input"
              format="HH:mm"
              value-format="HH:mm"
              :clearable="false"
            />
          </div>
          <div class="reminder-field">
            <el-text tag="label" :for="`${reminder.id}-end`" size="small">{{ t('end') }}</el-text>
            <el-time-picker
              :id="`${reminder.id}-end`"
              v-model="draft[reminder.id].end"
              class="reminder-input"
              format="HH:mm"
              value-format="HH:mm"
              :clearable="false"
            />
          </div>
          <div class="reminder-field">
            <el-text tag="label" :for="`${reminder.id}-interval`" size="small">{{ t('interval') }}</el-text>
            <el-input-number
              :id="`${reminder.id}-interval`"
              v-model="draft[reminder.id].intervalMinutes"
              class="reminder-input"
              :min="1"
              :max="1440"
              step-strictly
              controls-position="right"
            />
          </div>
          <el-switch v-model="draft[reminder.id].enabled" :aria-label="reminder.label" :active-text="t('enable')" />
        </div>
      </section>

      <div class="reminder-actions">
        <el-text size="small">{{ t('intervalHelp') }}</el-text>
        <el-button type="primary" native-type="submit">{{ t('saveSettings') }}</el-button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.health-reminders {
  min-height: 0;
  overflow: auto;
}

.notification-panel,
.reminder-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.notification-panel,
.reminder-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}

.notification-panel {
  padding: 16px 20px;
}

.notification-panel h2,
.reminder-card h2 {
  margin: 0;
  line-height: 1.5;
  font-size: inherit;
  font-weight: 600;
}

.notification-copy {
  display: grid;
  flex: 1 1 320px;
  gap: 6px;
  min-width: 0;
  line-height: 1.5;
}

.notification-panel :deep(.el-button) {
  max-width: 100%;
  min-height: 32px;
  height: auto;
  white-space: normal;
}

.reminder-form {
  display: grid;
  gap: 14px;
  margin-top: 16px;
}

.reminder-card {
  min-width: 0;
  padding: 14px 20px 16px;
}

.reminder-card h2 {
  margin-bottom: 10px;
}

.reminder-fields {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 12px 18px;
}

.reminder-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  width: 140px;
  min-width: 0;
  max-width: 100%;
}

.reminder-field > :deep(.reminder-input) {
  width: 100%;
}

.reminder-actions {
  padding-bottom: 8px;
  line-height: 1.5;
}
</style>
