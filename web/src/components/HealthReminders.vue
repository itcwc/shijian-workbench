<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import {
  browserNotificationStatus,
  HEALTH_REMINDERS,
  healthReminderSettings,
  saveHealthReminderSettings,
  showHealthNotification,
} from '../data/healthReminders'

const draft = reactive({
  water: { ...healthReminderSettings.value.water },
  walk: { ...healthReminderSettings.value.walk },
})
const permission = ref(browserNotificationStatus())
const requesting = ref(false)
const permissionLabels = computed(() => ({
  default: t('noPermission'),
  granted: t('granted'),
  denied: t('blocked'),
  unsupported: t('unsupported'),
}))

function refreshPermission() {
  permission.value = browserNotificationStatus()
}

onMounted(() => window.addEventListener('focus', refreshPermission))
onBeforeUnmount(() => window.removeEventListener('focus', refreshPermission))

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

function testNotification() {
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
      <div class="notification-copy">
        <h2><el-text size="large">{{ t('notifications') }}</el-text></h2>
        <el-text tag="p" role="status">{{ permissionLabels[permission] }}</el-text>
        <el-text tag="p" size="small">{{ t('keepOpen') }}</el-text>
      </div>
      <el-button v-if="permission === 'default'" type="primary" :loading="requesting" @click="enableNotifications">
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
