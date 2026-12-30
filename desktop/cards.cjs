const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { randomUUID } = require('node:crypto')

const page = join(__dirname, 'cards', 'index.html')
const pageURL = pathToFileURL(page).href
const preload = join(__dirname, 'cards', 'preload.cjs')
const clamp = (n, low, high) => Math.max(low, Math.min(n, high))
const saveTimeout = 6000
const saveFailed = { ok: false, reason: 'failed' }

function placement(screen, saved, quick, occupied) {
  const valid = saved && ['x', 'y', 'width', 'height'].every(k => Number.isSafeInteger(saved[k]) && Math.abs(saved[k]) < 100000)
  const display = valid ? screen.getDisplayMatching(saved) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const area = display.workArea
  const minWidth = quick ? 380 : 240
  const minHeight = quick ? 242 : 148
  const width = clamp(valid ? saved.width : (quick ? 460 : 316), minWidth, area.width)
  const height = clamp(valid ? saved.height : (quick ? 278 : 190), minHeight, area.height)
  const right = area.x + area.width - width
  const bottom = area.y + area.height - height
  let x = valid ? saved.x : area.x + Math.round((area.width - width) / 2)
  let y = valid ? saved.y : area.y + Math.round((area.height - height) / 2)
  if (!valid && !quick) {
    // Fill from the upper right, reusing empty slots left by closed windows.
    const rows = Math.max(1, Math.floor((area.height - 24) / (height + 14)))
    const columns = Math.max(1, Math.floor((area.width - 24) / (width + 14)))
    for (let slot = 0; slot < rows * columns; slot++) {
      x = right - 20 - Math.floor(slot / rows) * (width + 14)
      y = area.y + 20 + (slot % rows) * (height + 14)
      if (!occupied.some(box => box.x < x + width && box.x + box.width > x &&
        box.y < y + height && box.y + box.height > y)) break
    }
  }
  return { x: clamp(x, area.x, right), y: clamp(y, area.y, bottom), width, height, minWidth, minHeight }
}

function createCards({ mainWindow, icon, origin, showMain }, { BrowserWindow, screen } = require('electron')) {
  const contents = mainWindow.webContents
  const windows = new Map()
  const saves = new Map()
  let state, quick, request
  let disposed = false
  let pendingQuick = false

  function trusted() {
    return !disposed && !contents.isDestroyed() && contents.mainFrame.origin === origin
  }

  function send(action) {
    if (trusted()) contents.send('shijian:card-action', action)
  }

  function render(panel) {
    if (!panel.loaded || panel.win.isDestroyed()) return
    const { language, theme, colors } = state
    panel.win.webContents.send('card:render', {
      language, theme, colors, task: panel.task, top: panel.win.isAlwaysOnTop(),
    })
  }

  function present(panel) {
    panel.wantFocus = true
    if (panel.loaded) {
      panel.win.show()
      panel.win.focus()
      panel.win.webContents.send('card:focus')
    }
  }

  function remember(panel) {
    if (!panel.task || !panel.loaded || panel.win.isDestroyed()) return
    send({ type: 'placement', placement: {
      id: panel.task.id, bounds: panel.win.getBounds(), top: panel.win.isAlwaysOnTop(),
    } })
  }

  function submit(panel, draft) {
    if (!trusted() || request || !draft || typeof draft.title !== 'string' || !draft.title.trim() ||
      typeof draft.content !== 'string' || !state.colors.some(c => c.name === draft.color)) return
    request = randomUUID()
    send({
      type: 'create', request, title: draft.title, content: draft.content,
      color: draft.color, desktop: draft.desktop === true,
    })
    panel.timer = setTimeout(() => finish(false), 6000)
  }

  function finish(ok) {
    if (!quick || !request) return
    clearTimeout(quick.timer)
    request = undefined
    if (ok) quick.win.close()
    else quick.win.webContents.send('card:error')
  }

  function save(panel, edit) {
    if (!trusted() || !panel.task || windows.get(panel.task.id) !== panel ||
      !['title', 'content'].includes(edit?.field) || typeof edit.base !== 'string' ||
      typeof edit.value !== 'string') return saveFailed
    const { field, base } = edit
    const value = field === 'title' ? edit.value.trim() : edit.value
    if (field === 'title' && !value) return { ok: false, reason: 'empty' }

    // A title blur can race a content save. Match each receipt independently.
    const token = randomUUID()
    return new Promise(resolve => {
      const timer = setTimeout(() => complete(saveFailed), saveTimeout)
      function complete(result) {
        clearTimeout(timer)
        saves.delete(token)
        resolve(result)
      }
      saves.set(token, { panel, complete })
      try {
        send({ type: 'save', request: token, id: panel.task.id, field, base, value, expiresAt: Date.now() + saveTimeout })
      } catch {
        complete(saveFailed)
      }
    })
  }

  function open(task) {
    const bounds = placement(screen, task?.bounds, !task, Array.from(windows.values(), panel => panel.win.getBounds()))
    const win = new BrowserWindow({
      ...bounds, icon, title: 'Shijian · 事间', frame: false, show: false, skipTaskbar: true,
      minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: task?.top !== false,
      // Leave room for the rounded card edges and the floating pin. Quick capture stays opaque.
      ...(task ? { transparent: true, hasShadow: false, backgroundColor: '#00000000' }
        : { backgroundColor: state.theme === 'dark' ? '#1d1e1f' : '#ffffff' }),
      webPreferences: { preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    const panel = { win, task }
    const child = win.webContents
    child.setWindowOpenHandler(() => ({ action: 'deny' }))
    child.on('will-navigate', event => event.preventDefault())
    const fromCard = event => !disposed && !child.isDestroyed() && event.sender === child &&
      event.senderFrame === child.mainFrame && child.getURL() === pageURL
    child.ipc.handle('card:save', (event, edit) => fromCard(event) ? save(panel, edit) : saveFailed)
    child.ipc.on('card:action', (event, action, draft) => {
      if (!fromCard(event)) return
      if (action === 'close') return win.close()
      if (!task) {
        if (action === 'create') submit(panel, draft)
        return
      }
      if (action === 'pin') {
        win.setAlwaysOnTop(!win.isAlwaysOnTop())
        remember(panel)
        render(panel)
      } else if (action === 'done' || action === 'edit') {
        if (action === 'edit' && trusted()) showMain()
        send({ type: action, id: task.id })
      }
    })
    win.on('moved', () => remember(panel))
    win.on('resized', () => remember(panel))
    win.once('closed', () => {
      for (const pending of saves.values()) {
        if (pending.panel === panel) pending.complete(saveFailed)
      }
      if (task && windows.get(task.id) === panel) {
        windows.delete(task.id)
        send({ type: 'close', id: task.id })
      }
      if (quick === panel) {
        clearTimeout(panel.timer)
        quick = request = undefined
      }
    })
    child.once('did-finish-load', () => {
      panel.loaded = true
      render(panel)
      remember(panel)
      if (panel.wantFocus) present(panel)
      else win.showInactive()
    })
    win.loadFile(page).catch(() => { if (!win.isDestroyed()) win.destroy() })
    return panel
  }

  function openQuick() {
    if (disposed) return
    if (!state) { pendingQuick = true; return }
    quick ??= open()
    present(quick)
  }

  function update(event, payload) {
    if (!trusted() || event.sender !== contents || event.senderFrame !== contents.mainFrame || !payload) return
    if (payload.type === 'saved') {
      saves.get(payload.request)?.complete(payload.result)
      return
    }
    if (payload.type === 'result') {
      if (request && payload.request === request) finish(payload.ok === true)
      return
    }
    if (payload.type !== 'state' || !Array.isArray(payload.cards) || !Array.isArray(payload.colors) ||
      !payload.cards.every(card => typeof card?.id === 'string') ||
      !payload.colors.every(color => typeof color?.name === 'string')) return
    state = payload
    const visible = new Set(state.cards.map(card => card.id))
    for (const [id, panel] of windows) {
      if (!visible.has(id)) {
        windows.delete(id)
        panel.win.destroy()
      }
    }
    for (const task of state.cards) {
      let panel = windows.get(task.id)
      if (!panel) {
        panel = open(task)
        windows.set(task.id, panel)
      } else {
        panel.task = task
        render(panel)
      }
      if (task.id === state.focus) present(panel)
    }
    if (quick) render(quick)
    if (pendingQuick) {
      pendingQuick = false
      openQuick()
    }
  }

  function dispose() {
    disposed = true
    if (!contents.isDestroyed()) contents.ipc.removeListener('shijian:cards', update)
    if (quick) quick.win.destroy()
    for (const panel of windows.values()) panel.win.destroy()
    windows.clear()
  }
  contents.ipc.on('shijian:cards', update)
  return { openQuick, dispose }
}

module.exports = { createCards }
