const { randomBytes, randomUUID } = require('node:crypto')
const { createReadStream, createWriteStream, mkdirSync, mkdtempSync } = require('node:fs')
const { open, readFile, realpath, rm } = require('node:fs/promises')
const { createServer } = require('node:http')
const { networkInterfaces, tmpdir } = require('node:os')
const { join, sep, extname } = require('node:path')
const { pipeline } = require('node:stream/promises')
const { createInbox } = require('./transfer-inbox.cjs')

const idleTime = 30 * 60_000
const maxFileBytes = 514 * 1024 ** 2
const maxBatchBytes = 512 * 1024 ** 2
const maxManifestBytes = 1024 ** 2
const maxSessionBytes = 2 * 1024 ** 3
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
}

function privateAddress(ip) {
  return /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.)/.test(ip)
}

function lanOrigins(port) {
  const interfaces = Object.entries(networkInterfaces())
  const virtual = name => Number(/virtual|vmware|vbox|docker|hyper-v|vpn|wsl|vethernet/i.test(name))
  interfaces.sort(([a], [b]) => virtual(a) - virtual(b))
  return interfaces.flatMap(([, addresses]) => addresses)
    .filter(item => item.family === 'IPv4' && !item.internal && privateAddress(item.address))
    .map(item => `http://${item.address}:${port}`)
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

async function serveStatic(root, path, res) {
  const file = path === '/' ? '/index.html' : path
  const type = mime[extname(file)]
  if (!type || !/^\/(assets\/)?[\w-][\w.-]*$/.test(file)) return json(res, 404, { error: 'not_found' })
  const target = await realpath(join(root, file))
  if (!target.startsWith(root + sep)) return json(res, 404, { error: 'not_found' })
  // Electron's patched fs.readFile also supports assets inside app.asar.
  const bytes = await readFile(target)
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length })
  res.end(bytes)
}

function fileName(header) {
  try {
    const name = decodeURIComponent(header)
    if (/^[^<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e]{1,160}\.zip$/i.test(name)) return name
  } catch { /* Ignore malformed percent encoding. */ }
}

// A UTF-8 manifest precedes the payload. Only the manifest is buffered in memory.
async function readBatch(req, length) {
  const header = Buffer.alloc(length)
  const chunks = req.iterator({ destroyOnReturn: false })
  let offset = 0
  let remainder
  while (offset < length) {
    const { value, done } = await chunks.next()
    if (done) return
    const copied = value.copy(header, offset)
    offset += copied
    remainder = value.subarray(copied)
  }
  let entries
  try { entries = JSON.parse(header.toString('utf8')) } catch { return }
  if (!Array.isArray(entries) || !entries.length || entries.length > 500) return
  let total = 0
  for (const entry of entries) {
    if (typeof entry?.name !== 'string' || !entry.name || entry.name.length > 1024 ||
        !Number.isSafeInteger(entry.size) || entry.size < 0) return
    total += entry.size
  }
  if (total > maxBatchBytes) return
  async function* payload() {
    if (remainder.length) yield remainder
    yield* chunks
  }
  return { entries, total, stream: payload() }
}

async function upload(inbox, room, role, req, res) {
  const length = Number(req.headers['content-length'])
  const manifestSize = Number(req.headers['x-manifest-bytes'])
  if (!Number.isSafeInteger(length)) return json(res, 411, { error: 'length_required' })
  if (length > maxFileBytes + maxManifestBytes) return json(res, 413, { error: 'too_large' })
  if (!Number.isInteger(manifestSize) || manifestSize < 2 || manifestSize > Math.min(length, maxManifestBytes)) {
    return json(res, 400, { error: 'invalid_manifest' })
  }
  const size = length - manifestSize
  const receiving = role === 'guest'
  if (size > (receiving ? maxBatchBytes : maxFileBytes)) return json(res, 413, { error: 'too_large' })
  const name = fileName(req.headers['x-file-name'])
  if (!receiving && (!name || size < 22)) return json(res, 400, { error: 'invalid_zip' })
  // A saved batch continues to count towards this session's quota.
  if (room.bytes + size > maxSessionBytes || room.files.size + room.received + room.pending >= 128) {
    return json(res, 507, { error: 'session_full' })
  }
  room.pending++
  room.bytes += size
  const id = randomUUID()
  const path = join(room.dir, id)
  const abort = () => req.destroy()
  room.signal.addEventListener('abort', abort, { once: true })
  let saved = false
  try {
    const batch = await readBatch(req, manifestSize)
    if (!batch || (receiving && batch.total !== size)) return json(res, 400, { error: 'invalid_manifest' })
    const { entries, stream } = batch
    const createdAt = Date.now()
    room.signal.throwIfAborted()
    if (receiving) {
      await inbox.receive({ id, createdAt, entries, stream, signal: room.signal })
      saved = true
      room.received++
      room.touch()
      // The phone gets a receipt only. Local files never become session downloads.
      return json(res, 201, { id, size, createdAt, count: entries.length })
    }
    await pipeline(stream, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal: room.signal })
    const file = await open(path)
    try {
      const header = Buffer.alloc(4)
      await file.read(header)
      if (header.readUInt32LE() !== 0x04034b50) return json(res, 400, { error: 'invalid_zip' })
    } finally {
      await file.close()
    }
    room.signal.throwIfAborted()
    await inbox.sent({ id, createdAt, entries })
    if (room.signal.aborted) return inbox.mark(id, 'expired')
    const meta = { id, name, size, from: role, createdAt }
    room.files.set(id, meta)
    saved = true
    room.touch()
    json(res, 201, meta)
  } finally {
    room.signal.removeEventListener('abort', abort)
    room.pending--
    if (!saved) {
      room.bytes -= size
      if (!receiving) await rm(path, { force: true })
    }
  }
}

async function createTransferServer({ root, storageDir = tmpdir(), port = 0, localOnly = false,
  inboxDir, historyDir, openFolder }) {
  const webRoot = await realpath(root)
  const inbox = await createInbox({ inboxDir, historyDir })
  let session
  let expiryTimer
  let closing = false
  const cleanups = new Set()

  function endSession() {
    const room = session
    if (!room) return
    session = undefined
    clearTimeout(expiryTimer)
    room.abort.abort()
    const cleanup = Promise.all([
      rm(room.dir, { recursive: true, force: true, maxRetries: 4 }),
      inbox.mark([...room.files.keys()], 'expired'),
      ...room.uploads,
    ])
    cleanups.add(cleanup)
    cleanup.finally(() => cleanups.delete(cleanup)).catch(() => {})
    return cleanup
  }

  function startSession() {
    mkdirSync(storageDir, { recursive: true, mode: 0o700 })
    const abort = new AbortController()
    session = {
      token: randomBytes(32).toString('base64url'),
      dir: mkdtempSync(join(storageDir, 'shijian-transfer-')),
      abort, signal: abort.signal, paired: false, files: new Map(), uploads: new Set(),
      bytes: 0, pending: 0, received: 0,
      touch() {
        if (this !== session) return
        clearTimeout(expiryTimer)
        this.expiresAt = Date.now() + idleTime
        expiryTimer = setTimeout(endSession, idleTime)
        expiryTimer.unref()
      },
    }
    session.touch()
    return session
  }

  async function respond(req, res) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    const { localAddress, localPort, remoteAddress } = req.socket
    const { method, headers } = req
    const origin = `http://${headers.host}`
    const host = remoteAddress === '127.0.0.1' && localAddress === '127.0.0.1' &&
      (headers.host === `127.0.0.1:${localPort}` || headers.host === `localhost:${localPort}`)
    // Match the interface address exactly, rejecting forwarded hostnames and external sites.
    const lan = !localOnly && privateAddress(remoteAddress) && privateAddress(localAddress) &&
      headers.host === `${localAddress}:${localPort}`
    const denied = () => json(res, 403, { error: 'forbidden' })
    if (closing || (!host && !lan) || (headers.origin && headers.origin !== origin)) return denied()
    if (session && Date.now() >= session.expiresAt) endSession()
    const path = req.url.split('?')[0]
    if (!path.startsWith('/api/transfer/')) {
      if (!host && !session) return denied()
      if (method === 'GET' || method === 'HEAD') return serveStatic(webRoot, path, res)
      return json(res, 405, { error: 'method' })
    }
    const role = headers['x-transfer-role']
    const route = path.slice('/api/transfer/'.length)
    if (route === 'status' && method === 'GET') {
      if (!host && !session) return denied()
      return json(res, 200, { host })
    }
    if (role !== 'guest' && !(role === 'host' && host)) return denied()
    if (route === 'history' && method === 'GET') {
      if (role !== 'host') return denied()
      const query = new URLSearchParams(req.url.split('?')[1])
      const offset = Number(query.get('offset') ?? 0)
      const limit = Number(query.get('limit') ?? 20)
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        return json(res, 400, { error: 'invalid_page' })
      }
      return json(res, 200, { inboxDir, canOpen: !!openFolder, ...await inbox.list({ offset, limit }) })
    }
    const folder = /^folder(?:\/([a-f0-9-]{36}))?$/.exec(route)
    if (folder && method === 'POST') {
      if (role !== 'host' || headers.origin !== origin || !openFolder) return denied()
      await openFolder(await inbox.folder(folder[1]))
      return json(res, 204)
    }
    if (route === 'session' && method === 'POST') {
      if (role !== 'host' || headers.origin !== origin) return denied()
      endSession()
      const { token, expiresAt } = startSession()
      return json(res, 200, { token, expiresAt, origins: localOnly ? [] : lanOrigins(localPort) })
    }
    const room = session
    if (!room || headers.authorization !== 'Bearer ' + room.token) return json(res, 401, { error: 'expired' })
    if (route === 'session' && method === 'DELETE') {
      if (role !== 'host') return denied()
      await endSession()
      return json(res, 204)
    }
    if (route === 'files' && method === 'GET') {
      if (role === 'guest' && !room.paired) {
        room.paired = true
        room.touch()
      }
      const { paired, expiresAt, files } = room
      return json(res, 200, { paired, expiresAt, files: [...files.values()], received: room.received })
    }
    if (route === 'files' && method === 'POST') {
      const task = upload(inbox, room, role, req, res)
      const settled = task.catch(() => {})
      room.uploads.add(settled)
      try { return await task } finally { room.uploads.delete(settled) }
    }
    const id = /^files\/([\da-f-]+)$/.exec(route)?.[1]
    const meta = room.files.get(id)
    if (!meta) return json(res, 404, { error: 'not_found' })
    const file = join(room.dir, id)
    if (method === 'GET') {
      room.touch()
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': meta.size,
        'Content-Disposition': "attachment; filename=\"Shijian.zip\"; filename*=UTF-8''" + encodeURIComponent(meta.name).replace(/'/g, '%27'),
      })
      return pipeline(createReadStream(file), res, { signal: room.signal })
    }
    if (method === 'DELETE') {
      if (role !== 'host') return denied()
      await rm(file)
      room.files.delete(id)
      room.bytes -= meta.size
      await inbox.mark(id, 'removed')
      room.touch()
      return json(res, 204)
    }
    return json(res, 405, { error: 'method' })
  }

  const server = createServer({ requestTimeout: 15 * 60_000 }, (req, res) => {
    respond(req, res).catch(error => {
      if (res.destroyed || res.headersSent) return res.destroy()
      if (error.code === 'ENOENT') return json(res, 404, { error: 'not_found' })
      if (error.code === 'EINVAL') return json(res, 400, { error: 'invalid_batch' })
      if (error.code === 'ENOSPC') return json(res, 507, { error: 'disk_full' })
      json(res, 500, { error: 'server_error' })
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, localOnly ? '127.0.0.1' : '0.0.0.0', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    async close() {
      closing = true
      endSession()
      const closed = new Promise(resolve => server.close(resolve))
      server.closeAllConnections()
      await Promise.all([closed, ...cleanups])
    },
  }
}

module.exports = { createTransferServer }
