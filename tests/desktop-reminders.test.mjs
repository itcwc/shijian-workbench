import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { latestReminderTime, validReminder } from '../desktop/reminder-clock.mjs'
import { createReminders } from '../desktop/reminders.cjs'

const water = { enabled: true, start: '09:00', end: '18:00', intervalMinutes: 60 }
const walk = { ...water, enabled: false, intervalMinutes: 90 }
const settings = { water, walk }

function setup(t, time = '09:59:59') {
  const now = new Date('2026-05-20T' + time).getTime()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const dir = mkdtempSync(join(tmpdir(), 'shijian-reminder-'))
  const calls = new Map()
  const shown = []
  const errors = []
  let restored = 0
  const origin = 'http://127.0.0.1:5191'
  const senderFrame = { origin }
  const sender = {
    mainFrame: senderFrame,
    ipc: { handle: (key, fn) => calls.set(key, fn), removeHandler: key => calls.delete(key) },
    isDestroyed: () => false,
    send: key => errors.push(key),
  }
  const event = { sender, senderFrame }
  const sync = (rules = settings, language = 'en', source = event) =>
    calls.get('shijian:reminders')(source, rules, language)
  const sendTest = (source = event) => calls.get('shijian:reminder-test')(source)
  const powerMonitor = new EventEmitter()
  class Notification extends EventEmitter {
    static result = 'show'
    static isSupported() { return this.result !== 'unsupported' }
    constructor(options) { super(); this.options = options }
    show() {
      shown.push(this)
      if (Notification.result === 'throw') throw new Error('unavailable')
      if (Notification.result !== 'timeout') this.emit(Notification.result)
    }
  }
  const create = () => createReminders({
    mainWindow: { webContents: sender }, icon: 'test.ico', origin, showMain: () => { restored++ },
  }, { app: { getPath: () => dir }, powerMonitor, Notification })
  let controller = create()
  const dispose = () => controller.dispose()
  t.after(() => {
    dispose()
    rmSync(join(dir, 'reminder-times.json'), { force: true })
    rmdirSync(dir)
  })
  return {
    event, shown, errors, Notification, powerMonitor, sync, sendTest, calls, dispose,
    restart() { dispose(); controller = create() },
    get restored() { return restored },
  }
}

test('main process dispatches scheduled reminders without renderer ticks or browser notifications', t => {
  const ui = setup(t)
  assert.equal(ui.sync(), true)
  assert.equal(ui.shown.length, 0)
  t.mock.timers.tick(1000)
  assert.equal(ui.shown.length, 1)
  assert.equal(ui.shown[0].options.title, 'Water break')
  ui.shown[0].emit('click')
  assert.equal(ui.restored, 1)
  ui.sync(settings, 'zh-CN')
  ui.powerMonitor.emit('resume')
  ui.restart()
  ui.sync(settings, 'zh-CN')
  assert.equal(ui.shown.length, 1, 'no duplicates on reconfigure, resume or same-minute restart')
  t.mock.timers.tick(60 * 60_000)
  assert.equal(ui.shown.at(-1).options.title, '每日喝水提醒')
  assert.equal(ui.shown.length, 2)
  ui.sync({ water: { ...water, enabled: false }, walk })
  t.mock.timers.tick(60 * 60_000)
  assert.equal(ui.shown.length, 2)
  ui.dispose()
  assert.equal(ui.calls.size, 0)
  assert.equal(ui.powerMonitor.listenerCount('resume'), 0)
})

test('clock accepts an overnight range up to the end minute and rejects invalid input', () => {
  const night = { ...water, start: '22:00', end: '05:30', intervalMinutes: 90 }
  assert.ok(validReminder(night))
  assert.equal(latestReminderTime(night, new Date('2026-05-20T01:12:06')), new Date('2026-05-20T01:00:00').getTime())
  assert.equal(latestReminderTime(night, new Date('2026-05-20T05:30:59')), new Date('2026-05-20T05:30:00').getTime())
  assert.equal(latestReminderTime(night, new Date('2026-05-20T05:31:00')), undefined)
  for (const bad of [{ start: '24:00' }, { end: '22:00' }, { intervalMinutes: 0 }, { intervalMinutes: 1.5 }, { intervalMinutes: 1441 }]) {
    assert.equal(validReminder({ ...night, ...bad }), false)
  }
})

test('resume checks only the latest slot for each active schedule', t => {
  const ui = setup(t, '09:01:00')
  ui.sync({ water, walk: { ...walk, enabled: true } })
  assert.equal(ui.shown.length, 0)
  t.mock.timers.setTime(new Date('2026-05-20T12:47:08').getTime())
  ui.powerMonitor.emit('resume')
  ui.powerMonitor.emit('resume')
  assert.deepEqual(ui.shown.map(item => item.options.id), ['water', 'walk'])
})

test('only local main frame may sync valid rules or request a predefined test', async t => {
  const ui = setup(t)
  const { sender, senderFrame } = ui.event
  assert.equal(ui.sync({ water: {}, walk }), false)
  assert.equal(ui.sync(settings, 'unsupported'), false)
  assert.equal(ui.sync(settings, 'en', { sender, senderFrame: { ...senderFrame } }), false)
  assert.equal(ui.sync(settings, 'en', { sender: {}, senderFrame }), false)
  assert.equal(ui.sendTest(), false)
  assert.equal(ui.sync(settings, 'zh-CN'), true)
  senderFrame.origin = 'https://example.invalid'
  assert.equal(ui.sendTest(), false)
  assert.equal(ui.sync(), false)
  senderFrame.origin = 'http://127.0.0.1:5191'
  assert.equal(await ui.sendTest(), true)
  assert.equal(ui.shown[0].options.title, '事间健康提醒')
})

test('failed Windows toasts surface errors and do not retry every minute', async t => {
  const ui = setup(t, '10:00:00')
  ui.Notification.result = 'failed'
  ui.sync()
  await Promise.resolve()
  t.mock.timers.tick(60_000)
  assert.equal(ui.shown.length, 1)
  assert.deepEqual(ui.errors, ['shijian:reminder-failed'])
  for (const result of ['failed', 'throw', 'unsupported', 'timeout']) {
    ui.Notification.result = result
    const sent = ui.sendTest()
    if (result === 'timeout') t.mock.timers.tick(5000)
    assert.equal(await sent, false)
  }
})
