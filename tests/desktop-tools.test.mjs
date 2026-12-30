import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileFunction } from 'node:vm'

// Run only the orchestration module. No test may load Electron or the native tools.
const source = readFileSync(new URL('../desktop/desktop-tools.cjs', import.meta.url), 'utf8')
const load = compileFunction(source, ['module', 'require'], { filename: 'desktop-tools.cjs' })
const quick = 'Ctrl+Alt+N'
const capture = 'Ctrl+Alt+S'
const enabled = { quick: true, capture: true }
const disabled = { quick: false, capture: false }

function setup() {
  const origin = 'http://127.0.0.1:5191'
  const effects = []
  const keys = new Map()
  const changes = []
  const handlers = new Map()
  const ipc = Object.assign(new EventEmitter(), {
    handle: (name, handler) => handlers.set(name, handler),
    removeHandler: name => handlers.delete(name),
  })
  const mainFrame = { origin }
  const sender = { ipc, mainFrame, getURL: () => mainFrame.origin + '/', isDestroyed: () => false }
  const mainWindow = Object.assign(new EventEmitter(), {
    webContents: sender, hide: () => effects.push('hide'),
  })
  const event = { sender, senderFrame: mainFrame }
  const showMain = () => effects.push('show')
  const globalShortcut = {
    register(key, fn) {
      if (keys.has(key)) return false
      keys.set(key, fn)
      changes.push('+' + key)
      return true
    },
    unregister(key) {
      assert.ok(keys.delete(key), 'only unregister an active shortcut')
      changes.push('-' + key)
    },
  }
  let tray
  class Tray extends EventEmitter {
    constructor(icon) { super(); this.icon = icon; tray = this }
    setToolTip(name) { this.name = name }
    setContextMenu(template) { this.menu = template.filter(item => item.click) }
    destroy() { effects.push('destroy tray') }
  }
  const mocks = new Map([
    ['electron', {
      app: { quit: () => effects.push('quit') },
      Menu: { buildFromTemplate: template => template }, globalShortcut, Tray,
    }],
    ['./cards.cjs', { createCards: () => ({
      openQuick: () => effects.push('quick'), dispose: () => effects.push('dispose cards'),
    }) }],
    ['./capture.cjs', { createCapture: ({ getLanguage }) => ({
      start: () => effects.push('capture ' + getLanguage()), dispose: () => effects.push('dispose capture'),
    }) }],
    ['./reminders.cjs', { createReminders: () => ({ dispose: () => effects.push('dispose reminders') }) }],
    ['./updates.cjs', { createUpdates: () => ({ dispose: () => effects.push('dispose updates') }) }],
  ])
  const mod = { exports: {} }
  load(mod, name => {
    assert.ok(mocks.has(name), 'unexpected dependency ' + name)
    return mocks.get(name)
  })
  const { dispose } = mod.exports.createDesktopTools({ mainWindow, origin, icon: 'test.ico', showMain })
  const configure = (prefs = { quick, capture }, lang = 'en', from = event) =>
    handlers.get('shijian:configure')(from, prefs, lang)
  const send = (action, from = event) => ipc.emit('shijian:tool', from, action)
  const close = () => mainWindow.emit('close', { preventDefault: () => effects.push('prevent') })
  return { configure, send, close, keys, changes, effects, tray, event, dispose, handlers, ipc, globalShortcut }
}

test('tray switches language, preserves bindings and exposes actions with no main-window focus', () => {
  const ui = setup()
  assert.equal(ui.tray.icon, 'test.ico')
  assert.equal(ui.tray.name, 'Shijian')
  assert.match(ui.tray.menu[1].label, /Quick task/)
  assert.deepEqual(ui.configure(), enabled)
  ui.tray.menu[2].click()
  assert.deepEqual(ui.configure({ quick, capture }, 'zh-CN'), enabled)
  assert.equal(ui.tray.name, '事间')
  assert.match(ui.tray.menu[1].label, /快速新建任务.*Ctrl\+Alt\+N/)
  assert.match(ui.tray.menu[2].label, /截图与识字.*Ctrl\+Alt\+S/)
  assert.equal(ui.changes.length, 2)
  ui.tray.emit('click')
  for (const item of ui.tray.menu) item.click()
  assert.deepEqual(ui.effects, ['capture en', 'show', 'show', 'quick', 'capture zh-CN', 'quit'])
})

test('global shortcuts can swap, change independently or be turned off', () => {
  const ui = setup()
  ui.configure()
  ui.keys.get(quick)()
  ui.keys.get(capture)()
  assert.deepEqual(ui.configure({ quick: capture, capture: quick }), enabled)
  ui.keys.get(quick)()
  ui.keys.get(capture)()
  assert.deepEqual(ui.effects, ['quick', 'capture en', 'capture en', 'quick'])
  assert.deepEqual(ui.configure({ quick: '', capture: quick }), { quick: false, capture: true })
  assert.deepEqual([...ui.keys.keys()], [quick])
  assert.deepEqual(ui.configure({ quick: '', capture: '' }), disabled)
  assert.equal(ui.keys.size, 0)
  assert.ok(ui.tray.menu.every(item => !item.label.includes('Ctrl+Alt+')))
  ui.tray.menu[1].click()
  assert.equal(ui.effects.at(-1), 'quick')
})

test('conflicts leave the other binding and tray commands usable, then retry succeeds', () => {
  const ui = setup()
  const external = () => assert.fail('external binding must not run')
  ui.keys.set(quick, external)
  assert.deepEqual(ui.configure(), { quick: false, capture: true })
  assert.equal(ui.keys.get(quick), external)
  assert.doesNotMatch(ui.tray.menu[1].label, /Ctrl/)
  ui.tray.menu[1].click()
  ui.keys.get(capture)()
  assert.deepEqual(ui.effects, ['quick', 'capture en'])
  ui.keys.delete(quick)
  assert.deepEqual(ui.configure(), enabled)
  assert.deepEqual(ui.configure({ quick: 'Alt+F4', capture: 7 }), disabled)
  assert.equal(ui.keys.size, 0)
})

test('duplicate keys release the old capture binding and give quick entry priority', () => {
  const ui = setup()
  ui.configure()
  for (const key of [capture, quick]) {
    assert.deepEqual(ui.configure({ quick: key, capture: key }), { quick: true, capture: false })
    assert.deepEqual([...ui.keys.keys()], [key])
    ui.keys.get(key)()
  }
  assert.deepEqual(ui.effects, ['quick', 'quick'])
})

test('a throwing registration does not prevent the other command from binding', () => {
  const ui = setup()
  const register = ui.globalShortcut.register
  ui.globalShortcut.register = (key, fn) => {
    if (key === quick) throw new Error('shortcut unavailable')
    return register(key, fn)
  }
  assert.deepEqual(ui.configure(), { quick: false, capture: true })
  ui.tray.menu[1].click()
  ui.keys.get(capture)()
  assert.deepEqual(ui.effects, ['quick', 'capture en'])
})

test('closing before preferences arrive hides the main window and keeps desktop cards alive', () => {
  const ui = setup()
  ui.close()
  ui.tray.emit('click')
  assert.deepEqual(ui.effects, ['prevent', 'hide', 'show'])
})

test('default and enabled close-to-tray keep cards and shortcuts live until tray Quit', () => {
  for (const prefs of [{ quick, capture }, { quick, capture, closeToTray: true }]) {
    const ui = setup()
    ui.configure(prefs)
    ui.close()
    ui.keys.get(quick)()
    ui.tray.menu[0].click()
    ui.close()
    assert.deepEqual(ui.effects, ['prevent', 'hide', 'quick', 'show', 'prevent', 'hide'])
    ui.tray.menu.at(-1).click()
    assert.equal(ui.effects.at(-1), 'quit')
  }
})

test('explicitly disabling close-to-tray makes the main window close quit the app', () => {
  const ui = setup()
  ui.configure({ quick, capture, closeToTray: false })
  ui.close()
  assert.deepEqual(ui.effects, ['prevent', 'quit'])
})

test('only the local main frame can configure tools or run allowed commands', () => {
  const ui = setup()
  const { sender, senderFrame } = ui.event
  for (const from of [{ sender, senderFrame: { ...senderFrame } }, { sender, senderFrame: null }, { sender: {}, senderFrame }]) {
    assert.deepEqual(ui.configure({ quick, capture }, 'zh-CN', from), disabled)
    ui.send('quick', from)
  }
  const origin = senderFrame.origin
  senderFrame.origin = 'https://example.invalid'
  assert.deepEqual(ui.configure(), disabled)
  ui.send('hide')
  senderFrame.origin = origin
  assert.equal(ui.keys.size, 0)
  assert.equal(ui.tray.name, 'Shijian')
  for (const name of ['quit', 'constructor', '__proto__', null, ['capture']]) ui.send(name)
  assert.deepEqual(ui.effects, [])
  for (const name of ['quick', 'capture', 'hide']) ui.send(name)
  assert.deepEqual(ui.effects, ['quick', 'capture en', 'hide'])
})

test('quit releases only owned bindings, disposes each tool once and ignores late actions', () => {
  const ui = setup()
  ui.keys.set('Ctrl+Alt+Z', () => {})
  ui.configure()
  ui.dispose()
  ui.dispose()
  ui.close()
  ui.send('quick')
  assert.equal(ui.handlers.size, 0)
  assert.equal(ui.ipc.listenerCount('shijian:tool'), 0)
  assert.deepEqual([...ui.keys.keys()], ['Ctrl+Alt+Z'])
  assert.deepEqual(ui.effects.sort(), ['destroy tray', 'dispose capture', 'dispose cards', 'dispose reminders', 'dispose updates'])
})
