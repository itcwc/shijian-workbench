const { randomBytes, randomUUID } = require('node:crypto')
const { lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile } = require('node:fs/promises')
const { join, resolve } = require('node:path')

const invalid = () => Object.assign(new Error('Invalid transfer'), { code: 'EINVAL' })
const missing = () => Object.assign(new Error('Folder unavailable'), { code: 'ENOENT' })
const folderPattern = /^\d{4}-\d\d-\d\d\/\d{6}-[a-f0-9]{8}$/
const shellFile = /^(desktop\.ini|autorun\.inf)$|\.(lnk|url|scf|library-ms|search-ms|searchconnector-ms|website|pif|settingcontent-ms|\{[\da-f-]+\})$/i

function safeName(raw, used, incoming) {
  // Never interpret peer-supplied paths. Avoid Windows devices, alternate streams,
  // bidi extension spoofing and shortcuts interpreted by Explorer on folder open.
  let name = raw.split(/[\\/]/).pop().normalize()
    .replace(/[<>:"|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
    .replace(/[ .]+$/, '') || 'file'
  if (/^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(name)) name = '_' + name
  const dot = name.lastIndexOf('.')
  let ext = dot > 0 && Buffer.byteLength(name.slice(dot)) <= 40 ? name.slice(dot) : ''
  const stem = name.slice(0, name.length - ext.length)
  let base = ''
  for (const char of stem) {
    if (Buffer.byteLength(base + char + ext) > 220) break
    base += char
  }
  base = base.replace(/[ .]+$/, '') || 'file'
  if (incoming && shellFile.test(base + ext)) {
    base += ext
    ext = '.download'
  }
  let candidate = base + ext
  for (let i = 2; used.has(candidate.toUpperCase()); i++) candidate = base + ' (' + i + ')' + ext
  used.add(candidate.toUpperCase())
  return candidate
}

function batch(id, createdAt, entries, from) {
  if (typeof id !== 'string' || !id || !Number.isSafeInteger(createdAt) || createdAt < 0 ||
      !(new Date(createdAt).getFullYear() <= 9999) || !Array.isArray(entries) || !entries.length || entries.length > 500) throw invalid()
  const used = new Set()
  let bytes = 0
  const files = entries.map(entry => {
    if (typeof entry?.name !== 'string' || entry.name.length > 4096 ||
        !Number.isSafeInteger(entry.size) || entry.size < 0) throw invalid()
    bytes += entry.size
    if (bytes > 512 * 1024 ** 2) throw invalid()
    return { name: safeName(entry.name, used, from === 'guest'), size: entry.size }
  })
  return { id, createdAt, from, folder: '', entries: files }
}

async function directory(path) {
  // lstat rejects symlinks and Windows junctions without following them.
  if (!(await lstat(path)).isDirectory()) throw missing()
  return path
}

function fingerprint(stat) {
  return [stat.dev, stat.ino, stat.birthtimeNs, stat.mtimeNs, stat.size].join(':')
}

// Each entry consumes exactly its declared bytes, independent of HTTP chunk
// boundaries. Only the unread tail of the current chunk stays in memory.
async function writeBatch(dir, entries, stream, signal) {
  const input = stream[Symbol.asyncIterator]()
  let chunk
  async function next() {
    while (!chunk?.length) {
      signal?.throwIfAborted()
      const result = await input.next()
      if (result.done) return false
      if (!(result.value instanceof Uint8Array)) throw invalid()
      chunk = result.value
    }
    return true
  }
  try {
    for (const file of entries) {
      signal?.throwIfAborted()
      const path = join(dir, file.name)
      const handle = await open(path, 'wx', 0o600)
      try {
        let left = file.size
        while (left) {
          if (!await next()) throw invalid()
          const length = Math.min(left, chunk.length)
          await handle.writeFile(chunk.subarray(0, length), { signal })
          left -= length
          chunk = chunk.subarray(length)
        }
      } finally {
        await handle.close()
      }
      file.fingerprint = fingerprint(await lstat(path, { bigint: true }))
    }
    if (await next()) throw invalid()
  } finally {
    await input.return?.()
  }
}

async function createInbox({ inboxDir, historyDir }) {
  const root = resolve(inboxDir)
  const history = join(historyDir, 'transfer-history.json')
  let batches = []
  try {
    if (!(await lstat(history)).isFile()) throw missing()
    const saved = JSON.parse(await readFile(history, 'utf8'))
    if (!Array.isArray(saved) || !saved.every(item =>
      typeof item?.id === 'string' && ['host', 'guest'].includes(item.from) &&
      Array.isArray(item.entries) && item.entries.every(file => typeof file?.name === 'string')
    )) throw new SyntaxError('Invalid history')
    // Shares are backed by a live session only. Received files are independent.
    batches = saved
    for (const item of batches) if (item.status === 'available') item.status = 'expired'
  } catch (error) {
    // Preserve damaged metadata for recovery without blocking workspace startup.
    if (error instanceof SyntaxError) await rename(history, history + '.' + randomUUID() + '.bak')
    else if (error.code !== 'ENOENT') throw error
  }

  // Serialize the short history commits, not the file transfers themselves.
  let queue = Promise.resolve()
  function update(transform) {
    const pending = queue.then(async () => {
      const updated = transform(batches)
      if (updated === batches) return
      await mkdir(historyDir, { recursive: true, mode: 0o700 })
      const temp = history + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temp, JSON.stringify(updated), { flag: 'wx', mode: 0o600 })
        await rename(temp, history)
        batches = updated
      } finally {
        await rm(temp, { force: true })
      }
    })
    queue = pending.catch(() => {})
    return pending
  }

  function save(item) {
    return update(current => {
      if (current.some(existing => existing.id === item.id)) throw invalid()
      return [item, ...current].sort((a, b) => b.createdAt - a.createdAt)
    })
  }

  async function folder(id) {
    if (id === undefined) await mkdir(root, { recursive: true, mode: 0o700 })
    const base = await realpath(await directory(root))
    if (id === undefined) return base
    const item = batches.find(entry => entry.id === id && entry.from === 'guest')
    if (!item || !folderPattern.test(item.folder)) throw missing()
    const [day, leaf] = item.folder.split('/')
    return directory(join(await directory(join(base, day)), leaf))
  }

  async function receive({ id, createdAt, entries, stream, signal }) {
    const item = batch(id, createdAt, entries, 'guest')
    signal?.throwIfAborted()
    const date = new Date(createdAt)
    const pad = n => String(n).padStart(2, '0')
    const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('')
    const parent = join(await folder(), day)
    await mkdir(parent, { recursive: true, mode: 0o700 })
    await directory(parent)
    const leaf = time + '-' + randomBytes(4).toString('hex')
    item.folder = day + '/' + leaf
    let owned = await mkdtemp(join(parent, '.partial-'))
    try {
      await writeBatch(owned, item.entries, stream, signal)
      signal?.throwIfAborted()
      await directory(parent)
      await rename(owned, join(parent, leaf))
      owned = join(parent, leaf)
      await save(item)
    } catch (error) {
      await directory(parent)
      await rm(owned, { recursive: true, force: true, maxRetries: 3 })
      throw error
    }
  }

  async function sent({ id, createdAt, entries }) {
    await save({ ...batch(id, createdAt, entries, 'host'), status: 'available' })
  }

  async function mark(id, status) {
    if (status !== 'expired' && status !== 'removed') throw invalid()
    const ids = new Set(Array.isArray(id) ? id : [id])
    await update(current => {
      const matches = item => ids.has(item.id) && item.from === 'host' && item.status === 'available'
      return current.some(matches) ? current.map(item => matches(item) ? { ...item, status } : item) : current
    })
  }

  async function check(dir, entry) {
    if (!dir || !entry.name || /[\\/:]/.test(entry.name) || /^\.+$/.test(entry.name)) return 'missing'
    try {
      const stat = await lstat(join(dir, entry.name), { bigint: true })
      return stat.isFile() && fingerprint(stat) === entry.fingerprint ? 'present' : 'changed'
    } catch {
      return 'missing'
    }
  }

  async function list({ offset = 0, limit = 50 } = {}) {
    const items = []
    let total = 0
    for (const item of batches) {
      const start = Math.max(0, offset - total)
      total += item.entries.length
      if (start >= item.entries.length || items.length >= limit) continue
      const { id, createdAt, from, folder: relative } = item
      const dir = from === 'guest' ? await folder(id).catch(() => null) : null
      const page = item.entries.slice(start, start + limit - items.length)
      items.push(...await Promise.all(page.map(async entry => ({
        id, createdAt, from, folder: relative, name: entry.name, size: entry.size,
        status: from === 'host' ? item.status : await check(dir, entry),
      }))))
    }
    return { total, items }
  }

  return { receive, sent, mark, list, folder }
}

module.exports = { createInbox }
