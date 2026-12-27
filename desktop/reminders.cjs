const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { latestReminderTime, MINUTE_MS, validReminder } = require('./reminder-clock.mjs')

const copy = {
  'zh-CN': {
    water: ['每日喝水提醒', '该喝水了，起来喝几口水。'],
    walk: ['每日走动提醒', '该起身走动了，离开座位活动一会儿。'],
    test: ['事间健康提醒', '这是一条 Windows 测试通知。'],
  },
  en: {
    water: ['Water break', 'Time for a few sips of water.'],
    walk: ['Movement break', 'Stand up and take a short walk.'],
    test: ['Shijian reminders', 'This is a Windows test notification.'],
  },
}

function createReminders({ mainWindow, icon, origin, showMain }, electron = require('electron')) {
  const { app, Notification, powerMonitor } = electron
  const contents = mainWindow.webContents
  const { ipc } = contents
  const trusted = event => event.sender === contents && event.senderFrame === contents.mainFrame &&
    event.senderFrame?.origin === origin
  const marksPath = join(app.getPath('userData'), 'reminder-times.json')
  const marks = {}
  try {
    const saved = JSON.parse(readFileSync(marksPath, 'utf8'))
    for (const id of ['water', 'walk']) {
      if (Number.isSafeInteger(saved[id])) marks[id] = saved[id]
    }
  } catch { /* First run or no usable history. */ }

  const notifications = new Map()
  let settings, language, started, timer
  let disposed = false

  // Limit the IPC surface to predefined local messages, including the test.
  function notify(id) {
    if (!Notification.isSupported()) return Promise.resolve(false)
    const [title, body] = copy[language][id]
    return new Promise(resolve => {
      const timeout = setTimeout(() => finish(false), 5000)
      function finish(ok) {
        clearTimeout(timeout)
        resolve(ok)
      }
      try {
        const toast = new Notification({ id, groupId: 'health', title, body, icon })
        // Hold one native object per reminder so a click in Action Center can restore the app.
        notifications.set(id, toast)
        toast.once('click', () => { if (!disposed) showMain() })
        toast.once('show', () => finish(true))
        toast.once('failed', () => finish(false))
        toast.show()
      } catch {
        finish(false)
      }
    })
  }

  function check() {
    clearTimeout(timer)
    if (disposed || !settings || (!settings.water.enabled && !settings.walk.enabled)) return
    const now = new Date()
    let changed = false
    for (const id of ['water', 'walk']) {
      const due = latestReminderTime(settings[id], now)
      if (due === undefined || due < started || marks[id] === due) continue
      // Record attempts too. A blocked toast should not retry on every clock tick.
      marks[id] = due
      changed = true
      void notify(id).then(ok => {
        if (!ok && !disposed && !contents.isDestroyed()) contents.send('shijian:reminder-failed')
      })
    }
    if (changed) {
      try { writeFileSync(marksPath, JSON.stringify(marks)) } catch { /* Still deduplicated in memory. */ }
    }
    timer = setTimeout(check, MINUTE_MS - Date.now() % MINUTE_MS)
  }

  ipc.handle('shijian:reminders', (event, rules, lang) => {
    if (!trusted(event) || (lang !== 'zh-CN' && lang !== 'en') ||
      !validReminder(rules?.water) || !validReminder(rules?.walk)) return false
    settings = rules
    language = lang
    started = Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS
    check()
    return Notification.isSupported()
  })
  ipc.handle('shijian:reminder-test', event => trusted(event) && !!settings && notify('test'))
  powerMonitor.on('resume', check)

  return {
    dispose() {
      disposed = true
      clearTimeout(timer)
      powerMonitor.off('resume', check)
      if (!contents.isDestroyed()) {
        ipc.removeHandler('shijian:reminders')
        ipc.removeHandler('shijian:reminder-test')
      }
      notifications.clear()
    },
  }
}

module.exports = { createReminders }
