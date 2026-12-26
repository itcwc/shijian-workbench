const { app, BrowserWindow, dialog, Menu, shell } = require('electron')
const { join } = require('node:path')
const { createTransferServer } = require('./transfer-server.cjs')

const appId = 'com.itcwc.shijian'
let mainWindow
let server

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
  mainWindow = new BrowserWindow({
    width: 1240, height: 840, minWidth: 820, minHeight: 580,
    icon: join(__dirname, 'shijian.ico'),
    show: false, title: 'Shijian · 事间',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  const contents = mainWindow.webContents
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
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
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
