import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../web/src/i18n.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
})
const load = compileFunction(outputFiles[0].text, ['module', 'require', 'window', 'document', 'location', 'localStorage'])

function launch(installLocale, saved, search = '') {
  const mod = { exports: {} }
  const values = new Map([['shijian.language', saved]])
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const document = { documentElement: {}, querySelector: () => null }
  const window = installLocale ? { shijianDesktop: { installLocale } } : {}
  load(mod, createRequire(import.meta.url), window, document, { search }, storage)
  assert.equal(document.documentElement.lang, values.get('shijian.language'))
  return mod.exports.language.value
}

test('setup seeds a new profile without overriding Settings or an explicit link', () => {
  assert.equal(launch('zh-CN'), 'zh-CN')
  assert.equal(launch('en'), 'en')
  assert.equal(launch('zh-CN', 'en'), 'en')
  assert.equal(launch('en', 'zh-CN'), 'zh-CN')
  assert.equal(launch('en', 'en', '?lang=zh-CN'), 'zh-CN')
})

test('browsers and unsupported setup languages keep the English default', () => {
  assert.equal(launch(), 'en')
  assert.equal(launch('invalid'), 'en')
})
