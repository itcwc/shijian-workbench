<script setup lang="ts">
import { language, setLanguage, t, type Language } from '../i18n'

function changeLanguage(value: unknown) {
  if (value !== 'zh-CN' && value !== 'en') return
  setLanguage(value as Language)
}
</script>

<template>
  <section class="language-settings" aria-labelledby="language-title">
    <div>
      <h2 id="language-title"><el-text>{{ t('language') }}</el-text></h2>
      <el-text tag="p" size="small">{{ t('languageHelp') }}</el-text>
    </div>
    <el-radio-group :model-value="language" :aria-label="t('language')" @update:model-value="changeLanguage">
      <el-radio-button value="en">{{ t('english') }}</el-radio-button>
      <el-radio-button value="zh-CN">{{ t('simplifiedChinese') }}</el-radio-button>
    </el-radio-group>
  </section>
</template>

<style scoped>
.language-settings {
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

.language-settings h2 {
  margin: 0;
  font-size: inherit;
  font-weight: 600;
}

.language-settings p {
  margin-block-start: 6px;
  line-height: 1.5;
}
</style>
