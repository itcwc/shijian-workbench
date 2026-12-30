import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { createUpdates, getLatest, newer } from '../desktop/updates.cjs'

const release = tag_name => ({ tag_name, draft: false, prerelease: false, html_url: 'https://example.invalid/' })
const response = body => ({ ok: true, json: async () => body })
const url = 'https://github.com/itcwc/shijian-workbench/releases/latest'
const day = 86400000

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = mkdtempSync(join(tmpdir(), 'shijian-updates-'))
  const handlers = new Map()
  const ipc = Object.assign(new EventEmitter(), {
    handle: (name, fn) => handlers.set(name, fn),
    removeHandler: name => handlers.delete(name),
  })
  const origin = 'http://127.0.0.1:5191'
  const messages = [], toasts = [], requests = [], opened = []
  const sender = { ipc, mainFrame: { origin }, isDestroyed: () => false,
    send: (name, state) => { assert.equal(name, 'shijian:update-state'); messages.push(state) } }
  const event = { sender, senderFrame: sender.mainFrame }
  const mainWindow = { webContents: sender, isVisible: () => true, isMinimized: () => false }
  const net = {
    async fetch(endpoint, options) {
      requests.push({ endpoint, options })
      return response(release('v9.0.1'))
    },
  }
  class Notification extends EventEmitter {
    static isSupported() { return true }
    constructor(options) { super(); this.options = options }
    show() { toasts.push(this) }
    close() { this.closed = true }
  }
  const start = () => createUpdates({ mainWindow, origin, getLanguage: () => 'zh-CN' }, {
    app: { getPath: () => dir }, net, Notification, shell: { openExternal: async link => opened.push(link) },
  })
  let updates = start()
  const call = (name, data, from = event) => handlers.get('shijian:' + name)(from, data)
  t.after(() => { updates.dispose(); rmSync(dir, { recursive: true, force: true }) })
  return {
    call, requests, messages, mainWindow, net, toasts, opened, event, handlers, ipc,
    tick: async ms => { t.mock.timers.tick(ms); await setImmediate() },
    restart: () => { updates.dispose(); updates = start() },
    dispose: () => updates.dispose(),
  }
}

test('only numerically newer stable releases are eligible', async () => {
  assert.equal(newer('v0.10.1', '0.9.9'), true)
  assert.equal(newer('1.0.0', '0.99.99'), true)
  assert.equal(newer('v0.3.1', '0.3.1'), false)
  assert.equal(newer('0.3.9', '0.3.10'), false)
  for (const body of [{}, release('v1.0'), release('v1.0.1-beta.2'), release('v01.1.2'),
    { ...release('v2.0.0'), draft: true }, { ...release('v2.0.0'), prerelease: true }]) {
    await assert.rejects(getLatest({ fetch: async () => response(body) }))
  }
})

test('startup and daily checks use public metadata and notify once per release across restarts', async t => {
  const ui = setup(t)
  assert.equal(ui.call('updates').enabled, true)
  await ui.tick(7999)
  assert.equal(ui.requests.length, 0)
  await ui.tick(1)
  const { endpoint, options } = ui.requests[0]
  assert.equal(endpoint, 'https://api.github.com/repos/itcwc/shijian-workbench/releases/latest')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.body, undefined)
  assert.equal(ui.messages.at(-1).notify, true)
  assert.equal(ui.messages.at(-1).latest, '9.0.1')
  assert.equal(ui.opened.length, 0)
  await ui.tick(day)
  assert.equal(ui.requests.length, 2)
  ui.restart()
  ui.call('updates')
  await ui.tick(8000)
  assert.equal(ui.messages.filter(m => m.notify).length, 1)
  ui.net.fetch = async () => response(release('v9.1.0'))
  await ui.tick(day)
  assert.equal(ui.messages.filter(m => m.notify).length, 2)
  assert.equal(ui.toasts.length, 0)
})

test('automatic checks can be disabled persistently and manual requests still work', async t => {
  const ui = setup(t)
  ui.call('updates')
  ui.call('auto-check', false)
  ui.restart()
  assert.equal(ui.call('updates').enabled, false)
  await ui.tick(day)
  assert.equal(ui.requests.length, 0)
  const [a,b] = await Promise.all([ui.call('check-updates'), ui.call('check-updates')])
  assert.equal(a.status, 'available')
  assert.deepEqual(a,b)
  assert.equal(ui.requests.length, 1)
  assert(!ui.messages.some(m => m.notify))
  await ui.tick(day)
  assert.equal(ui.requests.length, 1)
  ui.call('auto-check', true)
  await ui.tick(8000)
  assert.equal(ui.requests.length, 2)
})

test('offline failures retry quietly and a background notification opens only the fixed release page', async t => {
  const ui = setup(t)
  ui.mainWindow.isMinimized = () => true
  const fetch = ui.net.fetch
  ui.net.fetch = async () => ({ ok: false, status: 403 })
  ui.call('updates')
  await ui.tick(8000)
  assert.equal(ui.messages.at(-1).status, 'failed')
  assert.equal(ui.toasts.length, 0)
  ui.net.fetch = fetch
  await ui.tick(3600000)
  assert.equal(ui.toasts.length, 1)
  assert.match(ui.toasts[0].options.body,/9\.0\.1/)
  assert.equal(ui.opened.length, 0)
  ui.toasts[0].emit('click')
  assert.deepEqual(ui.opened,[url])
  ui.dispose()
  assert(ui.toasts[0].closed)
  assert.equal(ui.handlers.size, 0)
  assert.equal(ui.ipc.listenerCount('shijian:open-release'), 0)
})

test('timeouts and switching off in flight prevent stale notifications', async t => {
  const ui = setup(t)
  ui.net.fetch = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(Error('timeout')))
  })
  ui.call('updates')
  await ui.tick(8000)
  await ui.tick(12000)
  assert.equal(ui.messages.at(-1).status, 'failed')
  let resolve
  ui.net.fetch = () => new Promise(done => { resolve = done })
  await ui.tick(3600000)
  ui.call('auto-check', false)
  resolve(response(release('v9.0.1')))
  await setImmediate()
  assert.equal(ui.messages.at(-1).status, 'idle')
  assert(!ui.messages.some(m => m.notify))
})

test('reject messages from other frames and ignore URLs supplied by callers', async t => {
  const ui = setup(t)
  for (const from of [{ ...ui.event, sender: {} }, { ...ui.event, senderFrame: { ...ui.event.senderFrame } }]) {
    ui.call('check-updates', null, from)
    ui.call('auto-check', false, from)
    ui.ipc.emit('shijian:open-release', from, 'https://example.invalid')
  }
  assert.equal(ui.requests.length, 0)
  assert.equal(ui.opened.length, 0)
  assert(ui.call('updates').enabled)
  ui.ipc.emit('shijian:open-release', ui.event, 'https://example.invalid')
  assert.deepEqual(ui.opened, [url])
  ui.net.fetch = async () => response(release('v0.0.1'))
  assert.equal((await ui.call('check-updates')).status, 'current')
})
