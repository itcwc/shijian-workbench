<script setup lang="ts">
import { t } from '../i18n'
import { isWorkbenchTheme, saveTheme, workbenchTheme } from '../data/theme'

function changeTheme(value: unknown) {
  if (!isWorkbenchTheme(value)) return

  try {
    saveTheme(value)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : t('themeError'))
  }
}
</script>

<template>
  <section class="theme-settings" aria-labelledby="theme-title">
    <div>
      <h2 id="theme-title"><el-text>{{ t('theme') }}</el-text></h2>
      <el-text tag="p" size="small">{{ t('themeHelp') }}</el-text>
    </div>
    <el-radio-group :model-value="workbenchTheme" :aria-label="t('theme')" @update:model-value="changeTheme">
      <el-radio-button value="light">{{ t('light') }}</el-radio-button>
      <el-radio-button value="dark">{{ t('dark') }}</el-radio-button>
    </el-radio-group>
  </section>
</template>

<style scoped>
.theme-settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
  padding: 18px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
}

.theme-settings h2 {
  margin: 0;
  font-size: inherit;
  font-weight: 600;
}

.theme-settings p {
  margin-block-start: 6px;
  line-height: 1.5;
}
</style>
