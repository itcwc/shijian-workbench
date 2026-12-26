const { randomBytes, randomUUID } = require('node:crypto')
const { createReadStream, createWriteStream, mkdirSync, mkdtempSync } = require('node:fs')
const { open, readFile, realpath, rm } = require('node:fs/promises')
const { createServer } = require('node:http')
const { networkInterfaces, tmpdir } = require('node:os')
const { join, sep, extname } = require('node:path')
const { pipeline } = require('node:stream/promises')

const idleTime = 30 * 60_000
const maxFileBytes = 514 * 1024 ** 2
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

async function upload(room, role, req, res) {
  const name = fileName(req.headers['x-file-name'])
  const size = Number(req.headers['content-length'])
  if (!name) return json(res, 400, { error: 'invalid_name' })
  if (!Number.isSafeInteger(size)) return json(res, 411, { error: 'length_required' })
  if (size > maxFileBytes) return json(res, 413, { error: 'too_large' })
  if (size < 22) return json(res, 400, { error: 'invalid_zip' })
  // Reserve space before reading. Concurrent requests share the same budget.
  if (room.bytes + size > maxSessionBytes || room.files.size + room.pending >= 128) {
    return json(res, 507, { error: 'session_full' })
  }
  room.pending++
  room.bytes += size
  const id = randomUUID()
  const path = join(room.dir, id)
  try {
    await pipeline(req, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal: room.signal })
    const file = await open(path)
    try {
      const header = Buffer.alloc(4)
      await file.read(header)
      if (header.readUInt32LE() !== 0x04034b50) return json(res, 400, { error: 'invalid_zip' })
    } finally {
      await file.close()
    }
    room.signal.throwIfAborted()
    const meta = { id, name, size, from: role, createdAt: Date.now() }
    room.files.set(id, meta)
    room.touch()
    json(res, 201, meta)
  } finally {
    room.pending--
    if (!room.files.has(id)) {
      room.bytes -= size
      await rm(path, { force: true })
    }
  }
}

async function createTransferServer({ root, storageDir = tmpdir(), port = 0, localOnly = false }) {
  const webRoot = await realpath(root)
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
    const cleanup = rm(room.dir, { recursive: true, force: true, maxRetries: 4 })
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
      abort, signal: abort.signal, paired: false, files: new Map(), bytes: 0, pending: 0,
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
      return json(res, 200, { paired, expiresAt, files: [...files.values()] })
    }
    if (route === 'files' && method === 'POST') return upload(room, role, req, res)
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
      if (role !== 'host' && meta.from !== role) return denied()
      await rm(file)
      room.files.delete(id)
      room.bytes -= meta.size
      room.touch()
      return json(res, 204)
    }
    return json(res, 405, { error: 'method' })
  }

  const server = createServer({ requestTimeout: 15 * 60_000 }, (req, res) => {
    respond(req, res).catch(error => {
      if (res.destroyed || res.headersSent) return res.destroy()
      if (error.code === 'ENOENT') return json(res, 404, { error: 'not_found' })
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
