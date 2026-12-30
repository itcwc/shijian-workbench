const { readFileSync, writeFileSync, renameSync } = require('node:fs')
const { join } = require('node:path')
const { version } = require('./package.json')

const repo = 'itcwc/shijian-workbench'
const api = 'https://api.github.com/repos/' + repo + '/releases/latest'
const releases = 'https://github.com/' + repo + '/releases/latest'
const hour = 60 * 60 * 1000

function stable(tag) {
  if (typeof tag !== 'string' || !/^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(tag)) {
    throw new Error('Invalid release version')
  }
  return tag.replace(/^v/, '')
}

function newer(latest, installed) {
  const a = stable(latest).split('.').map(Number)
  const b = stable(installed).split('.').map(Number)
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}

async function getLatest(net, signal) {
  const response = await net.fetch(api, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Shijian-Desktop' },
    credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
  })
  if (!response.ok) throw new Error('Release check failed')
  const release = await response.json()
  if (release.draft !== false || release.prerelease !== false) throw new Error('Not a stable release')
  return stable(release.tag_name)
}

function createUpdates({ mainWindow, origin, icon, getLanguage }, electron = require('electron')) {
  const { app, net, Notification, shell } = electron
  const contents = mainWindow.webContents
  const file = join(app.getPath('userData'), 'updates.json')
  let settings = { enabled: true }
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    settings = { enabled: saved.enabled !== false, notified: saved.notified }
  } catch { /* First launch or invalid preferences. */ }

  let state = { status: 'idle' }
  let timer, active, toast
  let started = false
  let disposed = false
  const trusted = event => !disposed && !contents.isDestroyed() && event.sender === contents &&
    event.senderFrame === contents.mainFrame && event.senderFrame?.origin === origin
  const snapshot = () => ({ ...state, version, enabled: settings.enabled })

  function persist(next) {
    writeFileSync(file + '.tmp', JSON.stringify(next))
    renameSync(file + '.tmp', file)
    settings = next
  }

  function send(notify = false) {
    if (!disposed && !contents.isDestroyed() && contents.mainFrame?.origin === origin) {
      contents.send('shijian:update-state', { ...snapshot(), notify })
    }
  }

  // Never open a URL supplied by the renderer or the release metadata.
  function openRelease() {
    if (!disposed) void shell.openExternal(releases).catch(() => {})
  }

  function notify(latest) {
    if (settings.notified === latest) return
    const next = { enabled: settings.enabled, notified: latest }
    try { persist(next) } catch { settings = next }
    if (mainWindow.isVisible() && !mainWindow.isMinimized()) return send(true)
    if (!Notification.isSupported()) return send(true)
    const zh = getLanguage() === 'zh-CN'
    try {
      toast = new Notification({
        icon, title: zh ? '事间有新版本' : 'Shijian update available',
        body: zh ? 'v' + latest + ' 已发布，点击查看并下载。' : 'Version ' + latest + ' is ready. Click to view the release.',
      })
      toast.once('click', openRelease)
      toast.once('failed', () => send(true))
      toast.show()
    } catch { send(true) }
  }

  function schedule(delay) {
    clearTimeout(timer)
    if (settings.enabled && !disposed) timer = setTimeout(() => check(true), delay)
  }

  function check(automatic) {
    if (disposed || (automatic && !settings.enabled)) return snapshot()
    if (active) {
      if (!automatic) active.automatic = false
      return active.promise
    }
    clearTimeout(timer)
    const controller = new AbortController()
    const request = { automatic, controller }
    active = request
    state = { status: 'checking' }
    send()
    const timeout = setTimeout(() => controller.abort(), 12000)
    request.promise = getLatest(net, controller.signal).then(latest => {
      if (active === request) state = newer(latest, version) ? { status: 'available', latest } : { status: 'current' }
    }).catch(() => {
      if (active === request) state = { status: 'failed' }
    }).then(() => {
      clearTimeout(timeout)
      if (active !== request) return snapshot()
      active = undefined
      schedule(state.status === 'failed' ? hour : 24 * hour)
      send()
      if (request.automatic && state.status === 'available') notify(state.latest)
      return snapshot()
    })
    return request.promise
  }

  function setEnabled(enabled) {
    if (settings.enabled === enabled) return snapshot()
    persist({ ...settings, enabled })
    if (!enabled && active?.automatic) {
      active.controller.abort()
      active = undefined
      state = { status: 'idle' }
    }
    schedule(8000)
    send()
    return snapshot()
  }

  const handlers = {
    'shijian:updates': () => {
      if (!started) {
        started = true
        schedule(8000)
      }
      return snapshot()
    },
    'shijian:auto-check': value => typeof value === 'boolean' ? setEnabled(value) : snapshot(),
    'shijian:check-updates': () => check(false),
  }
  for (const [name, handler] of Object.entries(handlers)) {
    contents.ipc.handle(name, (event, value) => trusted(event) ? handler(value) : undefined)
  }
  function open(event) { if (trusted(event)) openRelease() }
  contents.ipc.on('shijian:open-release', open)

  return {
    dispose() {
      disposed = true
      clearTimeout(timer)
      active?.controller.abort()
      active = undefined
      toast?.close()
      if (!contents.isDestroyed()) {
        for (const name of Object.keys(handlers)) contents.ipc.removeHandler(name)
        contents.ipc.removeListener('shijian:open-release', open)
      }
    },
  }
}

module.exports = { createUpdates, getLatest, newer }
