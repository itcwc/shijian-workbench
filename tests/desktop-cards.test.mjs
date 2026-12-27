import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { createCards } from '../desktop/cards.cjs'

const task = { id: 'one', title: 'Test task', content: 'Notes', color: 'primary', done: false }
const draft = { title: 'New task', content: '', color: 'primary', desktop: true }
const origin = 'http://127.0.0.1:5191'

function channel() {
  const messages = []
  const contents = Object.assign(new EventEmitter(), {
    ipc: new EventEmitter(), mainFrame: { origin }, messages,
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
