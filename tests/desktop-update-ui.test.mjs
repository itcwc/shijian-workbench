import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../web/src/data/desktopUpdates.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
})
const load = compileFunction(outputFiles[0].text, ['module', 'require', 'window', 'document', 'location', 'ElMessage'])
const idle = { version: '0.3.1', enabled: true, status: 'idle' }
const available = { ...idle, status: 'available', latest: '0.3.2' }

function setup(overrides) {
  let listener
  let opened = 0
  const errors = []
  const desktop = {
    getUpdateState: async () => idle,
    onUpdateState(fn) { listener = fn; return () => { listener = undefined } },
    openRelease() { opened++ },
    setAutoCheck: async enabled => ({ ...idle, enabled }),
    checkForUpdates: async () => available,
    ...overrides,
  }
  const mod = { exports: {} }
  load(mod, createRequire(import.meta.url), { shijianDesktop: desktop },
    { documentElement: {}, querySelector: () => null }, { search: '?lang=en' }, { error: msg => errors.push(msg) })
  const ui = mod.exports
  const stop = ui.startDesktopUpdates()
  return { ...ui, stop, emit: state => listener?.(state), get opened() { return opened }, errors }
}

test('only an explicit foreground event shows a notice, once per version, without opening a page', async () => {
  const ui = setup()
  ui.emit(available)
  assert.equal(ui.updateNotice.value, undefined)
  ui.emit({ ...available, notify: true })
  await Promise.resolve() // The initial idle snapshot may arrive after an event.
  assert.deepEqual(ui.updateState.value, { ...available, notify: true })
  assert.equal(ui.updateNotice.value, available.latest)
  ui.updateNotice.value = undefined
  ui.emit({ ...available, notify: true })
  assert.equal(ui.updateNotice.value, undefined)
  ui.emit({ ...available, latest: '0.4.0', notify: true })
  assert.equal(ui.updateNotice.value, '0.4.0')
  assert.equal(ui.opened, 0)
  ui.openRelease()
  assert.equal(ui.opened, 1)
  assert.equal(ui.updateNotice.value, undefined)
  ui.stop()
  ui.emit({ ...available, notify: true })
  assert.equal(ui.updateNotice.value, undefined)
})

test('manual checks work with automatic checks off, coalesce double clicks and allow retry', async () => {
  let calls = 0
  const ui = setup({
    async checkForUpdates() {
      if (++calls === 1) throw Error('offline')
      return { ...available, enabled: false }
    },
  })
  await Promise.resolve()
  await ui.setAutoCheck(false)
  assert.equal(ui.updateState.value.enabled, false)
  await Promise.all([ui.checkForUpdates(), ui.checkForUpdates()])
  assert.equal(calls, 1)
  assert.equal(ui.updateState.value.status, 'failed')
  assert.equal(ui.checkingManually.value, false)
  assert.deepEqual(ui.errors, [])
  await ui.checkForUpdates()
  assert.equal(ui.updateState.value.status, 'available')
  assert.equal(ui.updateNotice.value, undefined)
})

test('silent failures leave the workspace alone and preference errors keep the prior setting', async () => {
  const ui = setup({ async setAutoCheck() { throw Error('read-only') } })
  ui.emit({ ...idle, status: 'failed' })
  assert.equal(ui.updateNotice.value, undefined)
  assert.deepEqual(ui.errors, [])
  await ui.setAutoCheck(false)
  assert.equal(ui.errors.length, 1)
  assert.equal(ui.savingAutoCheck.value, false)
  assert.equal(ui.updateState.value.enabled, true)
})

test('legacy desktop preloads without update IPC do not expose update settings', () => {
  const ui = setup({ onUpdateState: undefined, getUpdateState: undefined })
  assert.equal(ui.updateState.value, undefined)
  ui.stop()
})
