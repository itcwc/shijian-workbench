const { execFile } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { join, extname } = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: delay } = require('node:timers/promises')

// Convert the overlay's normalized CSS coordinates to the actual pixel grid. DesktopCapturer
// may return different dimensions from the requested display size, particularly at 125/150%.
function pixelBounds(rect, { width, height }) {
  if (!rect) return
  const { left, top, right, bottom } = rect
  if (![left, top, right, bottom].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return
  const x = Math.round(left * width)
  const y = Math.round(top * height)
  const w = Math.round(right * width) - x
  const h = Math.round(bottom * height) - y
  if (w <= 0 || h <= 0) return
  return { x, y, width: w, height: h }
}

function recognize(png, language, signal) {
  // Read the fixed script from app.asar. No recognized text, image bytes or user paths
  // enter a command line. The only input is the selected PNG on stdin.
  const script = readFileSync(join(__dirname, 'capture-ocr.ps1'), 'utf8')
  const executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const selected = language === 'en' || language === 'zh-CN' ? language : 'auto'
  return new Promise(resolve => {
    const child = execFile(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, timeout: 45000, encoding: 'utf8', signal,
      env: { ...process.env, SHIJIAN_OCR_LANGUAGE: selected },
    }, (error, output) => {
      if (error) {
        const missing = error.code === 2 || error.code === 'ENOENT'
        return resolve({ ok: false, error: missing ? 'unavailable' : 'failed' })
      }
      // WinRT separates every Han character with a space. Keep Latin words and newlines.
      const text = output.trim().replace(/\r\n/g, '\n')
        .replace(/([\p{Script=Han}，。、；：！？])[ \t]+(?=[\p{Script=Han}，。、；：！？])/gu, '$1')
      resolve(text ? { ok: true, text } : { ok: false, error: 'empty' })
    })
    // A missing language pack can terminate the reader before stdin has been consumed.
    child.stdin.on('error', () => {})
    child.stdin.end(png)
  })
}

function createCapture({ mainWindow, icon, origin, showMain, getLanguage }) {
  const { app, BrowserWindow, screen, desktopCapturer, dialog, clipboard, nativeImage } = require('electron')
  const contents = mainWindow.webContents
  const ipc = contents.ipc
  const overlayFile = join(__dirname, 'capture-overlay.html')
  const overlayURL = pathToFileURL(overlayFile).href
  let active
  let selected
  let disposed = false
  const trusted = event => !disposed && !contents.isDestroyed() &&
    event.senderFrame === contents.mainFrame && new URL(contents.getURL()).origin === origin
  const current = session => active === session && !disposed && !mainWindow.isDestroyed()

  function finish(session, outcome) {
    if (session !== active) return
    active = undefined
    clearTimeout(session.timer)
    session.screen = undefined
    if (session.window && !session.window.isDestroyed()) session.window.destroy()
    if (disposed || mainWindow.isDestroyed()) return
    if (session.restore || outcome) showMain()
    if (outcome && new URL(contents.getURL()).origin === origin) {
      if (outcome === 'error') contents.send('capture:error', 'capture-failed')
      else {
        selected = { image: outcome, png: outcome.toPNG(), abort: new AbortController() }
        contents.send('capture:result', {
          image: 'data:image/png;base64,' + selected.png.toString('base64'), ...outcome.getSize(),
        })
      }
    }
  }

  async function start() {
    if (disposed || mainWindow.isDestroyed()) return
    if (selected) return showMain()
    if (active) return active.window?.focus()
    const session = { restore: mainWindow.isFocused() && mainWindow.isVisible() }
    active = session
    try {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      if (session.restore) mainWindow.hide()
      // Wait for the workbench or the tray menu to leave the Windows compositor.
      await delay(170)
      if (!current(session)) return
      session.timer = setTimeout(() => finish(session, 'error'), 15000)
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.round(display.size.width * display.scaleFactor),
          height: Math.round(display.size.height * display.scaleFactor),
        },
      })
      if (!current(session)) return
      const source = sources.find(item => item.display_id === String(display.id)) ??
        (sources.length === 1 && !sources[0].display_id ? sources[0] : undefined)
      if (!source || source.thumbnail.isEmpty()) return finish(session, 'error')
      const scaleFactor = Math.max(1, ...source.thumbnail.getScaleFactors())
      const png = source.thumbnail.toPNG({ scaleFactor })
      session.screen = scaleFactor === 1 ? source.thumbnail : nativeImage.createFromBuffer(png)
      const size = session.screen.getSize()
      const overlay = session.window = new BrowserWindow({
        ...display.bounds, enableLargerThanScreen: true, frame: false, show: false,
        skipTaskbar: true, movable: false, resizable: false, minimizable: false,
        maximizable: false, alwaysOnTop: true, icon, backgroundColor: '#101828',
        webPreferences: {
          preload: join(__dirname, 'capture-preload.cjs'),
          sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false,
          spellcheck: false, backgroundThrottling: false,
        },
      })
      const page = overlay.webContents
      const accept = event => current(session) && event.senderFrame === page.mainFrame &&
        page.getURL() === overlayURL
      page.setWindowOpenHandler(() => ({ action: 'deny' }))
      page.on('will-navigate', event => event.preventDefault())
      page.on('before-input-event', (_event, input) => {
        if (input.key === 'Escape') finish(session)
      })
      page.on('render-process-gone', () => finish(session, 'error'))
      overlay.on('closed', () => finish(session))
      page.ipc.once('selection:ready', event => {
        if (!accept(event)) return
        clearTimeout(session.timer)
        overlay.setAlwaysOnTop(true, 'screen-saver')
        overlay.setBounds(display.bounds)
        overlay.show()
        overlay.focus()
      })
      page.ipc.on('selection:cancel', event => {
        if (accept(event)) finish(session)
      })
      page.ipc.on('selection:crop', (event, rect) => {
        if (!accept(event)) return
        const bounds = pixelBounds(rect, size)
        if (!bounds) return finish(session)
        try {
          const crop = session.screen.crop(bounds)
          finish(session, crop.isEmpty() ? 'error' : crop)
        } catch { finish(session, 'error') }
      })
      await overlay.loadFile(overlayFile)
      if (!current(session) || page.getURL() !== overlayURL) return
      page.send('selection:image', { png, ...size, language: getLanguage?.() })
    } catch { finish(session, 'error') }
  }

  function clear() {
    selected?.abort.abort()
    selected = undefined
  }
  const clearSelection = event => { if (trusted(event)) clear() }
  ipc.on('capture:clear', clearSelection)
  contents.on('did-finish-load', clear)
  contents.on('render-process-gone', clear)

  function handle(channel, action) {
    ipc.handle(channel, async (event, arg) => {
      if (!trusted(event) || !selected) return { ok: false, error: 'no-image' }
      try { return await action(selected, arg) }
      catch { return { ok: false, error: 'failed' } }
    })
  }
  handle('capture:ocr', async (shot, language) => {
    if (!shot.running) {
      shot.running = recognize(shot.png, language, shot.abort.signal).finally(() => { shot.running = undefined })
    }
    return shot.running
  })
  handle('capture:copy', shot => {
    clipboard.writeImage(shot.image)
    return { ok: true }
  })
  handle('capture:save', async shot => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: join(app.getPath('pictures'), 'Shijian-' + stamp + '.png'),
      filters: [{ name: 'PNG', extensions: ['png'] }],
    })
    if (canceled || !filePath || selected !== shot) return { ok: false, error: 'canceled' }
    if (extname(filePath).toLowerCase() !== '.png') return { ok: false, error: 'failed' }
    await writeFile(filePath, shot.png)
    return { ok: true }
  })

  function dispose() {
    disposed = true
    if (active) finish(active)
    clear()
    if (contents.isDestroyed()) return
    contents.off('did-finish-load', clear)
    contents.off('render-process-gone', clear)
    ipc.off('capture:clear', clearSelection)
    for (const channel of ['capture:ocr', 'capture:copy', 'capture:save']) ipc.removeHandler(channel)
  }
  return { start, dispose }
}

module.exports = { createCapture, pixelBounds, recognize }
