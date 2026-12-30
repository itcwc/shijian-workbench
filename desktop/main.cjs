const { app, BrowserWindow, dialog, Menu, nativeTheme, shell } = require('electron')
const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { createTransferServer } = require('./transfer-server.cjs')

const appId = 'com.itcwc.shijian'
const windows = process.platform === 'win32'
// Match the workspace header and keep its 1px bottom border visible.
const caption = {
  light: { color: '#ffffff', symbolColor: '#303133', height: 59 },
  dark: { color: '#141414', symbolColor: '#e5eaf3', height: 59 },
}
let mainWindow
let server
let tools

function showMain() {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function installLanguageArgs() {
  if (!app.isPackaged || !windows) return []
  try {
    const locale = readFileSync(join(process.resourcesPath, 'install-locale'), 'utf8').trim()
    return ['zh-CN', 'en'].includes(locale) ? ['--install-locale=' + locale] : []
  } catch {
    return [] // Unpacked builds and older installations have no installer hint.
  }
}

async function start() {
  app.setAppUserModelId(appId)
  Menu.setApplicationMenu(null)
  // Use a fixed origin so the task store and preferences survive restarts.
  server = await createTransferServer({
    root: app.isPackaged ? join(process.resourcesPath, 'web') : join(__dirname, '..', 'dist'),
    storageDir: join(app.getPath('temp'), 'Shijian'),
    inboxDir: join(app.getPath('downloads'), 'Shijian'),
    historyDir: app.getPath('userData'),
    async openFolder(path) {
      const error = await shell.openPath(path)
      if (error) throw new Error(error)
    },
    port: 5191,
  })
  const origin = new URL(server.url).origin
  // Windows loads ICOs by file path. An app.asar path returns an empty icon.
  const icon = join(app.isPackaged ? process.resourcesPath : __dirname, 'shijian.ico')
  mainWindow = new BrowserWindow({
    width: 1240, height: 840, minWidth: 820, minHeight: 580,
    icon,
    show: false, title: 'Shijian · 事间',
    ...(windows && { titleBarStyle: 'hidden', titleBarOverlay: caption.light }),
    webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      preload: windows ? join(__dirname, 'preload.cjs') : undefined,
      additionalArguments: installLanguageArgs(),
    },
  })
  const contents = mainWindow.webContents
  if (windows) {
    mainWindow.setAppDetails({ appId, appIconPath: icon, appIconIndex: 0 })
    const { createDesktopTools } = require('./desktop-tools.cjs')
    tools = createDesktopTools({ mainWindow, icon, origin, showMain })
    contents.ipc.on('shijian:theme', (event, theme) => {
      if (event.senderFrame !== contents.mainFrame || new URL(contents.getURL()).origin !== origin) return
      if (theme !== 'light' && theme !== 'dark') return
      nativeTheme.themeSource = theme
      mainWindow.setBackgroundColor(caption[theme].color)
      mainWindow.setTitleBarOverlay(caption[theme])
    })
  }
  contents.session.setPermissionRequestHandler((frame, permission, respond) => {
    respond(permission === 'notifications' && frame === contents && new URL(frame.getURL()).origin === origin)
  })
  contents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url)
    if (target.origin === 'https://itcwc.github.io' || target.origin === 'https://github.com') {
      void shell.openExternal(target.href)
    }
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  await mainWindow.loadURL(server.url)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showMain)
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    tools?.dispose()
    tools = undefined
    if (!server) return
    event.preventDefault()
    const closing = server
    server = undefined
    closing.close().catch(console.error).finally(() => app.quit())
  })
  app.whenReady().then(start).catch(error => {
    const busy = error.code === 'EADDRINUSE'
    dialog.showErrorBox('Shijian · 事间', busy
      ? 'Port 5191 is in use. Please free the port and restart Shijian.\n端口 5191 已被占用，请释放端口后重新打开事间。'
      : error.message)
    app.quit()
  })
}
