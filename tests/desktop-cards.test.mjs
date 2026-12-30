import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'
import { createCards } from '../desktop/cards.cjs'

const task = { id: 'one', title: 'Test task', content: 'Notes', color: 'primary', done: false }
const draft = { title: 'New task', content: '', color: 'primary', desktop: true }
const origin = 'http://127.0.0.1:5191'

function channel() {
  const messages = []
  const handlers = new Map()
  const contents = Object.assign(new EventEmitter(), {
    ipc: Object.assign(new EventEmitter(), {
      handle: (name, fn) => handlers.set(name, fn),
      invoke: (name, ...args) => handlers.get(name)(...args),
    }),
    mainFrame: { origin }, messages,
    isDestroyed: () => false,
    setWindowOpenHandler() {},
    send(name, body) { messages.push({ name, body }) },
  })
  return contents
}

function setup(t) {
  const opened = []
  const display = { workArea: { x: 0, y: 0, width: 1280, height: 760 } }
  const screen = {
    getDisplayMatching: () => display, getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({}),
  }
  let shows = 0
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      this.top = options.alwaysOnTop
      this.webContents = channel()
      opened.push(this)
    }
    async loadFile(path) {
      this.webContents.getURL = () => pathToFileURL(path).href
      this.webContents.emit('did-finish-load')
    }
    focus() { this.focused = true }
    show() { this.active = true }
    showInactive() { this.active = false }
    isDestroyed() { return this.closed }
    close() { this.closed = true; this.emit('closed') }
    destroy() { this.close() }
    getBounds() {
      const { x, y, width, height } = this.options
      return { x, y, width, height }
    }
    isAlwaysOnTop() { return this.top }
    setAlwaysOnTop(next) { this.top = next }
    action(name, payload, override) {
      const sender = this.webContents
      sender.ipc.emit('card:action', { sender, senderFrame: sender.mainFrame, ...override }, name, payload)
    }
    async save(edit, override) {
      const sender = this.webContents
      return sender.ipc.invoke('card:save', { sender, senderFrame: sender.mainFrame, ...override }, edit)
    }
  }
  const sender = channel()
  const manager = createCards({ mainWindow: { webContents: sender }, origin, showMain: () => { shows++ } }, { BrowserWindow, screen })
  t.after(manager.dispose)
  function sync(payload, override) {
    sender.ipc.emit('shijian:cards', { sender, senderFrame: sender.mainFrame, ...override }, payload)
  }
  const update = (cards, focus, override) => sync({ type: 'state', colors: [{ name: 'primary' }], language: 'en', theme: 'light', cards, focus }, override)
  return { manager, update, sync, sender, opened, get shows() { return shows } }
}

test('each desktop window shows one task, reuses its window, and reports only its own actions', t => {
  const ui = setup(t)
  const other = { ...task, id: 'two', title: 'Other' }
  ui.update([task, other], task.id)
  const [first, second] = ui.opened
  assert.equal(first.active, true)
  assert.equal(second.active, false)
  assert.notDeepEqual(first.getBounds(), second.getBounds())
  assert.equal(first.options.webPreferences.sandbox, true)
  assert.equal(first.options.webPreferences.nodeIntegration, false)
  ui.update([{ ...task, done: true }, other])
  assert.equal(ui.opened.length, 2)
  const state = first.webContents.messages.at(-1).body
  assert.equal(state.task.done, true)
  assert.equal(state.cards, undefined)
  first.action('pin')
  assert.equal(first.top, false)
  assert.equal(second.top, true)
  assert.equal(ui.sender.messages.at(-1).body.placement.top, false)
  first.action('done', { id: 'two' })
  assert.deepEqual(ui.sender.messages.at(-1).body, { type: 'done', id: task.id })
  first.action('edit')
  assert.equal(ui.shows, 1)
  first.action('close')
  assert.deepEqual(ui.sender.messages.at(-1).body, { type: 'close', id: task.id })
  const count = ui.sender.messages.length
  ui.update([])
  assert.equal(second.closed, true)
  assert.equal(ui.sender.messages.length, count)
})

test('restored bounds stay on the current display and quitting preserves the layout', t => {
  const ui = setup(t)
  ui.update([{ ...task, top: false, bounds: { x: -1600, y: 4200, width: 370, height: 230 } }])
  const [card] = ui.opened
  assert.equal(card.top, false)
  assert.deepEqual(card.getBounds(), { x: 0, y: 530, width: 370, height: 230 })
  ui.manager.dispose()
  assert.equal(card.closed, true)
  assert.equal(ui.sender.messages.some(m => m.body.type === 'close'), false)
  assert.equal(ui.sender.ipc.listenerCount('shijian:cards'), 0)
})

test('quick entry queues before first sync and only closes after a matching successful receipt', t => {
  const ui = setup(t)
  ui.manager.openQuick()
  ui.update([])
  ui.manager.openQuick()
  assert.equal(ui.opened.length, 1)
  const [quick] = ui.opened
  quick.action('create', draft)
  quick.action('create', draft)
  assert.equal(ui.sender.messages.length, 1)
  const { request } = ui.sender.messages[0].body
  assert.ok(request)
  assert.deepEqual(ui.sender.messages[0].body, { ...draft, request, type: 'create' })
  ui.sync({ type: 'result', request: 'wrong', ok: true })
  assert.ok(!quick.closed)
  ui.sync({ type: 'result', request, ok: false })
  assert.equal(quick.webContents.messages.at(-1).name, 'card:error')
  assert.ok(!quick.closed)
  quick.action('create', draft)
  ui.sync({ type: 'result', request: ui.sender.messages.at(-1).body.request, ok: true })
  assert.equal(quick.closed, true)
  assert.equal(ui.shows, 0)
})

test('ignore unrelated frames, untrusted origins, and actions outside a window’s role', t => {
  const ui = setup(t)
  ui.update([task], undefined, { senderFrame: { origin } })
  ui.update([task], undefined, { sender: {} })
  ui.sender.mainFrame.origin = 'https://example.invalid'
  ui.update([task])
  assert.equal(ui.opened.length, 0)
  ui.sender.mainFrame.origin = origin
  ui.update([task])
  ui.manager.openQuick()
  const [card, quick] = ui.opened
  const before = ui.sender.messages.length
  quick.action('create', draft, { senderFrame: {} })
  quick.action('create', { ...draft, title: '  ' })
  quick.action('create', { ...draft, color: 'invalid' })
  quick.action('edit')
  card.action('create', draft)
  card.action('edit', null, { sender: {} })
  card.webContents.getURL = () => 'https://example.invalid'
  card.action('done')
  assert.equal(ui.shows, 0)
  assert.equal(ui.sender.messages.length, before)
})

const titleEdit = { field: 'title', value: '  新标题  ', base: task.title }
const failed = { ok: false, reason: 'failed' }

test('inline saves are bound to the sender and can receive replies out of order without showing the main window', async t => {
  const ui = setup(t)
  ui.update([task, { ...task, id: 'two' }])
  const [card] = ui.opened
  const title = card.save({ ...titleEdit, id: 'two', done: true })
  const content = card.save({ field: 'content', value: '   \n', base: task.content })
  const [a, b] = ui.sender.messages.slice(-2).map(m => m.body)
  assert.deepEqual(a, { type: 'save', id: task.id, field: 'title', value: '新标题', base: task.title,
    request: a.request, expiresAt: a.expiresAt })
  assert.equal(b.value, '   \n')
  assert.notEqual(a.request, b.request)
  const conflict = { ok: false, reason: 'conflict', value: 'Updated elsewhere' }
  const success = { ok: true, value: a.value }
  ui.sync({ type: 'saved', request: a.request, result: failed }, { senderFrame: {} })
  ui.sync({ type: 'saved', request: b.request, result: conflict })
  ui.sync({ type: 'saved', request: a.request, result: success })
  assert.deepEqual(await title, success)
  assert.deepEqual(await content, conflict)
  assert.equal(ui.shows, 0)
})

test('reject empty titles, invalid fields, quick entry, and untrusted frames before sending edits', async t => {
  const ui = setup(t)
  ui.update([task])
  ui.manager.openQuick()
  const [card, quick] = ui.opened
  const before = ui.sender.messages.length
  assert.deepEqual(await quick.save(titleEdit), failed)
  assert.deepEqual(await card.save({ ...titleEdit, value: '  ' }), { ok: false, reason: 'empty' })
  assert.deepEqual(await card.save({ ...titleEdit, field: 'screenshots' }), failed)
  assert.deepEqual(await card.save({ ...titleEdit, base: null }), failed)
  assert.deepEqual(await card.save(titleEdit, { senderFrame: {} }), failed)
  assert.deepEqual(await card.save(titleEdit, { sender: quick.webContents }), failed)
  ui.sender.mainFrame.origin = 'https://example.invalid'
  assert.deepEqual(await card.save(titleEdit), failed)
  ui.sender.mainFrame.origin = origin
  card.webContents.getURL = () => 'https://example.invalid'
  assert.deepEqual(await card.save(titleEdit), failed)
  assert.equal(ui.sender.messages.length, before)
})

test('a missing receipt times out and closing the window settles outstanding saves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const ui = setup(t)
  ui.update([task])
  const [card] = ui.opened
  const first = card.save(titleEdit)
  t.mock.timers.tick(6000)
  assert.deepEqual(await first, failed)
  const retry = card.save(titleEdit)
  ui.update([])
  assert.deepEqual(await retry, failed)
  assert.deepEqual(await card.save(titleEdit), failed)
})

// Connect the real Vue stores to the in-memory Electron windows above.
test('inline edits preserve the other field, localized text, task metadata, and attachments', async t => {
  const ui = setup(t)
  const { outputFiles } = await build({
    stdin: {
      contents: "export * from './desktopCards'; export * from './taskStore'; export { language } from '../i18n'",
      resolveDir: fileURLToPath(new URL('../web/src/data/', import.meta.url)),
    },
    bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
  })
  const load = compileFunction(outputFiles[0].text, ['module', 'require', 'document', 'location', 'localStorage', 'window'])
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const desktop = {
    syncCards: ui.sync,
    onCardAction(fn) {
      ui.sender.send = (_, action) => fn(action)
      return () => {}
    },
  }
  const mod = { exports: {} }
  load(mod, createRequire(import.meta.url), { documentElement: {}, querySelector: () => null },
    { search: '' }, storage, { shijianDesktop: desktop })
  const app = mod.exports
  const sample = app.tasks.value[0]
  sample.screenshots = ['389fb955-93bd-4a76-b36b-33a4445ccbe1']
  sample.pinned = true
  app.language.value = 'zh-CN'
  const text = app.displayText(sample)
  assert.notEqual(text.title, sample.title)
  t.after(app.startDesktopCards(() => assert.fail('unexpected editor')))
  app.showDesktopCard(sample.id)
  const [card] = ui.opened
  const edit = { field: 'title', base: text.title, value: '新标题' }
  assert.deepEqual(await card.save(edit), { ok: true, value: edit.value })
  assert.equal(app.tasks.value[0].content, text.content)
  const content = '   第一行\n第二行  \n'
  const results = await Promise.all([
    card.save({ field: 'content', base: text.content, value: content }),
    card.save({ ...edit, base: edit.value, value: '新标题 2' }),
  ])
  assert.deepEqual(results, [{ ok: true, value: content }, { ok: true, value: '新标题 2' }])
  assert.deepEqual({ ...app.tasks.value[0] }, { ...sample, title: '新标题 2', content })
  const persisted = () => JSON.parse(values.get(app.TASK_STORAGE_KEY))[0]
  assert.deepEqual(persisted().screenshots, [...sample.screenshots])
  assert.equal(persisted().content, content)
  assert.deepEqual(await card.save(edit), { ok: false, reason: 'conflict', value: '新标题 2' })
  storage.setItem = () => { throw new Error('full') }
  assert.deepEqual(await card.save({ ...edit, base: '新标题 2' }), failed)
  assert.equal(app.tasks.value[0].title, '新标题 2')
  assert.equal(persisted().title, '新标题 2')
})
