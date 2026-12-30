<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink, Keyboard, Monitor, PanelsTopLeft, RefreshCw, Scissors } from 'lucide-vue-next'
import { t } from '../i18n'
import { desktop, desktopPreferences as prefs, bindings, defaultTools } from '../data/desktopTools'
import { checkForUpdates, checkingManually, openRelease, savingAutoCheck, setAutoCheck, updateState as update } from '../data/desktopUpdates'

const tools = [
  { key: 'quick', title: 'desktopQuick', detail: 'desktopQuickHelp', icon: PanelsTopLeft },
  { key: 'capture', title: 'screenCapture', detail: 'screenHelp', icon: Scissors },
] as const
const accelerators = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter => 'Ctrl+Alt+' + letter)
const checking = computed(() => checkingManually.value || update.value?.status === 'checking')
</script>

<template>
  <section class="desktop-options">
    <div class="group">
      <div class="line">
        <div>
          <h2><Keyboard :size="17" />{{ t('globalKeys') }}</h2>
          <p>{{ t('globalKeysHelp') }}</p>
        </div>
        <el-button @click="prefs = { ...defaultTools, closeToTray: prefs.closeToTray }">{{ t('resetKeys') }}</el-button>
      </div>
      <div v-for="tool in tools" :key="tool.key" class="line">
        <div>
          <h3><component :is="tool.icon" :size="16" />{{ t(tool.title) }}</h3>
          <p>{{ t(tool.detail) }}</p>
          <p v-if="prefs[tool.key] && !bindings[tool.key]" class="conflict" role="alert">{{ t('keyBusy') }}</p>
        </div>
        <div class="controls">
          <select v-model="prefs[tool.key]" :aria-label="t(tool.title)">
            <option value="">{{ t('keysOff') }}</option>
            <option v-for="key in accelerators" :key="key" :value="key" :disabled="key === prefs[tool.key === 'quick' ? 'capture' : 'quick']">{{ key }}</option>
          </select>
          <el-button @click="desktop?.runTool(tool.key)">{{ t('tryNow') }}</el-button>
        </div>
      </div>
    </div>
    <div class="group">
      <div class="line">
        <div>
          <h2><Monitor :size="17" />{{ t('trayTitle') }}</h2>
          <p>{{ t('trayHelp') }}</p>
        </div>
        <el-button @click="desktop?.runTool('hide')">{{ t('hideToTray') }}</el-button>
      </div>
      <div class="line">
        <div><h3>{{ t('closeToTray') }}</h3><p>{{ t('closeHelp') }}</p></div>
        <el-switch v-model="prefs.closeToTray" :aria-label="t('closeToTray')" />
      </div>
    </div>
    <div v-if="update" class="group software-updates">
      <div class="line">
        <div>
          <h2><RefreshCw :size="17" />{{ t('softwareUpdates') }}</h2>
          <p role="status">
            {{ t('currentVersion') }} v{{ update.version }}
            <span v-if="checking"> · {{ t('checkingUpdates') }}</span>
            <span v-else-if="update.status === 'current'"> · {{ t('updatesCurrent') }}</span>
            <span v-else-if="update.status === 'available' && update.latest"> · {{ t('updateAvailable') }} v{{ update.latest }}</span>
            <span v-else-if="update.status === 'failed'" class="conflict"> · {{ t('updateFailed') }}</span>
          </p>
        </div>
        <div class="controls update-actions">
          <el-button v-if="update.status === 'available' || update.status === 'failed'" link type="primary" @click="openRelease">
            {{ t(update.status === 'available' ? 'updateDownload' : 'viewReleases') }}<ExternalLink :size="13" />
          </el-button>
          <el-button :loading="checking" :disabled="savingAutoCheck" @click="checkForUpdates">{{ t('checkUpdates') }}</el-button>
        </div>
      </div>
      <div class="line">
        <div><h3>{{ t('autoCheckUpdates') }}</h3><p>{{ t('autoCheckHelp') }}</p></div>
        <el-switch :model-value="update.enabled" :aria-label="t('autoCheckUpdates')" :loading="savingAutoCheck"
          :disabled="checkingManually" @change="setAutoCheck" />
      </div>
    </div>
    <p class="tip">{{ t('desktopCardHelp') }}</p>
  </section>
</template>

<style scoped>
.desktop-options { overflow: auto; padding-bottom: 60px; }
.group { background: var(--el-bg-color); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 16px; }
.line, .controls, h2, h3 { display: flex; align-items: center; gap: 8px; }
.line { flex-wrap: wrap; justify-content: space-between; padding: 18px 20px; gap: 12px; }
.line > div:first-child { flex: 1 1 235px; }
.line + .line { border-top: 1px solid var(--el-border-color-lighter); }
h2, h3 { margin: 0; font-size: 16px; font-weight: 600; }
h3 { font-size: 14px; }
svg { color: var(--el-color-primary); }
p { font-size: 13px; line-height: 1.65; color: var(--el-text-color-regular); margin: 6px 0 0; }
.conflict { color: var(--el-color-danger); }
.update-actions { flex-wrap: wrap; }
.update-actions .el-button { margin-left: 0; }
.update-actions svg { margin-left: 5px; }
.tip { color: var(--el-text-color-secondary); }
select { padding: 0 8px; height: 32px; width: 132px; color: var(--el-text-color-primary); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: 4px; cursor: pointer; }
</style>
