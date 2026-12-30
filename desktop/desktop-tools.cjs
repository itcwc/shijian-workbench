const { app, globalShortcut, Menu, Tray } = require('electron')
const { createCards } = require('./cards.cjs')
const { createReminders } = require('./reminders.cjs')
const { createCapture } = require('./capture.cjs')
const { createUpdates } = require('./updates.cjs')

function createDesktopTools(options) {
  const { mainWindow, origin, icon, showMain } = options
  const contents = mainWindow.webContents
  const trusted = event => !disposed && event.sender === contents &&
    event.senderFrame === contents.mainFrame && event.senderFrame?.origin === origin
  let language = 'en'
  // Keep desktop cards alive even if the window closes before preferences arrive.
  let background = true
  let disposed = false
  const registered = new Map()
  const tray = new Tray(icon)
  const cards = createCards(options)
  const reminders = createReminders(options)
  const capture = createCapture({ ...options, getLanguage: () => language })
  const updates = createUpdates({ ...options, getLanguage: () => language })
  const actions = {
    quick: () => cards.openQuick(),
    capture: () => capture.start(),
    hide: () => mainWindow.hide(),
  }

  function menu() {
    const zh = language === 'zh-CN'
    const tool = (name, label) => ({
      label: registered.has(name) ? label + '    ' + registered.get(name) : label,
      click: actions[name],
    })
    tray.setToolTip(zh ? '事间' : 'Shijian')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: zh ? '打开事间' : 'Open Shijian', click: showMain },
      { type: 'separator' },
      tool('quick', zh ? '快速新建任务' : 'Quick task'),
      tool('capture', zh ? '截图与识字' : 'Screenshot and OCR'),
      { type: 'separator' },
      { label: zh ? '退出事间' : 'Quit Shijian', click: () => app.quit() },
    ]))
  }

  // Release only our own previous bindings, including when two keys are swapped.
  contents.ipc.handle('shijian:configure', (event, prefs, lang) => {
    if (!trusted(event) || !prefs || disposed) return { quick: false, capture: false }
    background = prefs.closeToTray !== false
    language = lang === 'zh-CN' ? lang : 'en'
    const status = { quick: false, capture: false }
    for (const [name, shortcut] of registered) {
      if (prefs[name] === shortcut && !(name === 'capture' && prefs.quick === shortcut)) continue
      globalShortcut.unregister(shortcut)
      registered.delete(name)
    }
    for (const name of Object.keys(status)) {
      const shortcut = prefs[name]
      if (typeof shortcut !== 'string' || !/^Ctrl\+Alt\+[A-Z]$/.test(shortcut)) continue
      if (name === 'capture' && shortcut === prefs.quick) continue
      try {
        if (registered.has(name) || globalShortcut.register(shortcut, actions[name])) {
          registered.set(name, shortcut)
          status[name] = true
        }
      } catch { /* Windows rejected this binding. The tray action is still available. */ }
    }
    menu()
    return status
  })
  contents.ipc.on('shijian:tool', (event, action) => {
    if (trusted(event) && typeof action === 'string' && Object.hasOwn(actions, action)) actions[action]()
  })

  function close(event) {
    if (disposed) return
    event.preventDefault()
    if (background) mainWindow.hide()
    else app.quit()
  }
  mainWindow.on('close', close)
  tray.on('click', showMain)
  menu()

  return {
    dispose() {
      if (disposed) return
      disposed = true
      mainWindow.removeListener('close', close)
      if (!contents.isDestroyed()) {
        contents.ipc.removeHandler('shijian:configure')
        contents.ipc.removeAllListeners('shijian:tool')
      }
      for (const shortcut of registered.values()) globalShortcut.unregister(shortcut)
      tray.destroy()
      updates.dispose()
      capture.dispose()
      reminders.dispose()
      cards.dispose()
    },
  }
}

module.exports = { createDesktopTools }
