import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createInbox } from '../desktop/transfer-inbox.cjs'

const createdAt = new Date(2026, 0, 9, 3, 4, 5).getTime()
const entry = { name: '照片.png', size: 4 }
const incoming = () => ({
  id: 'photo', createdAt, entries: [entry], stream: Readable.from([Buffer.of(1, 2, 3, 4)]),
})

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), 'shijian-inbox-test-'))
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 3 }))
  const paths = { inboxDir: join(base, 'Shijian'), historyDir: join(base, 'data') }
  return { base, paths, inbox: await createInbox(paths) }
}

test('writes raw entries across chunk boundaries and empty files, without a second ZIP', async t => {
  const { inbox, paths } = await setup(t)
  assert.equal(await inbox.folder(), paths.inboxDir)
  async function* stream() {
    yield Buffer.of(1, 2)
    yield Buffer.of(3, 4, 5, 6, 7)
    yield Buffer.of(8)
  }
  const empty = { name: '空.txt', size: 0 }
  await inbox.receive({ id: 'photo', createdAt, stream: stream(), entries: [empty, entry, empty, entry, empty] })
  const { total, items } = await inbox.list()
  assert.equal(total, 5)
  assert.deepEqual(items.map(file => file.name), ['空.txt', '照片.png', '空 (2).txt', '照片 (2).png', '空 (3).txt'])
  assert.ok(items.every(file => file.id === 'photo' && file.createdAt === createdAt && file.status === 'present'))
  assert.match(items[0].folder, /^2026-01-09\/030405-[a-f0-9]{8}$/)
  const dir = await inbox.folder('photo')
  assert.equal(dir, join(paths.inboxDir, items[0].folder))
  assert.equal((await readdir(dir)).length, 5)
  assert.deepEqual(await readFile(join(dir, '照片.png')), Buffer.of(1, 2, 3, 4))
  assert.deepEqual(await readFile(join(dir, '照片 (2).png')), Buffer.of(5, 6, 7, 8))
  assert.deepEqual(await readFile(join(dir, '空 (2).txt')), Buffer.alloc(0))
})

test('tracks moves, deletions and replacements after restart without reading file contents', async t => {
  const { inbox, paths, base } = await setup(t)
  await inbox.receive(incoming())
  const saved = await createInbox(paths)
  const dir = await saved.folder('photo')
  const path = join(dir, entry.name)
  const status = async () => (await saved.list()).items[0].status
  assert.equal(await status(), 'present')
  await rename(dir, join(base, 'moved'))
  assert.equal(await status(), 'missing')
  await assert.rejects(saved.folder('photo'), { code: 'ENOENT' })
  await rename(join(base, 'moved'), dir)
  assert.equal(await status(), 'present')
  await rename(path, join(base, 'original.png'))
  await writeFile(path, Buffer.of(4, 3, 2, 1))
  assert.equal(await status(), 'changed')
  await rm(path)
  assert.equal(await status(), 'missing')
  assert.equal((await saved.list()).total, 1)
})

test('history commits serialize, paginate by file and expire only available outgoing shares', async t => {
  const { inbox, paths } = await setup(t)
  const entries = [{ ...entry, name: 'C:\\private\\photo.jpg' }, entry]
  const sent = i => inbox.sent({ id: String(i), createdAt: createdAt + i, entries })
  await Promise.all([inbox.receive(incoming()), sent(1), sent(2), sent(3), sent(4)])
  const page = await inbox.list({ offset: 1, limit: 4 })
  assert.equal(page.total, 9)
  assert.deepEqual(page.items.map(item => item.id), ['4', '3', '3', '2'])
  assert.ok(page.items.every(item => item.status === 'available' && item.from === 'host' && !item.folder))
  assert.equal(page.items[1].name, 'photo.jpg')
  await inbox.mark('1', 'removed')
  await inbox.mark(['photo', '1', '2', '3'], 'expired')
  assert.deepEqual((await inbox.list()).items.map(item => item.status), [
    'available', 'available', 'expired', 'expired', 'expired', 'expired', 'removed', 'removed', 'present',
  ])
  const saved = await createInbox(paths)
  assert.equal((await saved.list()).items[0].status, 'expired')
  await assert.rejects(saved.folder('1'), { code: 'ENOENT' })
  assert.doesNotMatch(await readFile(join(paths.historyDir, 'transfer-history.json'), 'utf8'), /private/)
})

test('rejects truncated, extra and cancelled streams and rolls back failed history writes', async t => {
  const { inbox, paths } = await setup(t)
  for (const size of [3, 5]) {
    await assert.rejects(inbox.receive({ ...incoming(), stream: Readable.from([Buffer.alloc(size)]) }), { code: 'EINVAL' })
  }
  const cancel = new AbortController()
  async function* stopped() {
    yield Buffer.of(1, 2)
    cancel.abort()
    yield Buffer.of(3, 4)
  }
  await assert.rejects(inbox.receive({ ...incoming(), stream: stopped(), signal: cancel.signal }), { name: 'AbortError' })
  await writeFile(paths.historyDir, 'blocks history folder')
  await assert.rejects(inbox.receive(incoming()))
  assert.deepEqual(await readdir(join(paths.inboxDir, '2026-01-09')), [])
  assert.equal((await inbox.list()).total, 0)
})

test('normalizes unsafe and duplicate names, preserving the original bytes', async t => {
  const { inbox } = await setup(t)
  const names = ['../a.txt', '..\\A.txt', 'NUL', 'a:b', 'desktop.ini', 'PIC.lNk', 'X.URL.', 'file.scf', 'x.library-ms']
  const entries = names.map(name => ({ name, size: 1 }))
  const data = Buffer.from(names.map((_, i) => i))
  await inbox.receive({ ...incoming(), entries, stream: Readable.from([data]) })
  const dir = await inbox.folder('photo')
  const expected = [
    'a.txt', 'A (2).txt', '_NUL', 'a_b', 'desktop.ini.download', 'PIC.lNk.download',
    'X.URL.download', 'file.scf.download', 'x.library-ms.download',
  ]
  for (const [i, name] of expected.entries()) assert.deepEqual(await readFile(join(dir, name)), Buffer.of(i))
})

test('rejects replaced output directories including Windows junctions', async t => {
  const { base, inbox, paths } = await setup(t)
  const outside = join(base, 'outside')
  await mkdir(outside)
  await inbox.receive(incoming())
  const parent = join(paths.inboxDir, '2026-01-09')
  await rename(parent, join(base, 'previous'))
  await symlink(outside, parent, 'junction')
  await assert.rejects(inbox.folder('photo'), { code: 'ENOENT' })
  assert.equal((await inbox.list()).items[0].status, 'missing')
  await assert.rejects(inbox.receive({ ...incoming(), id: 'new' }), { code: 'ENOENT' })
  assert.deepEqual(await readdir(outside), [])
})

test('preserves an unreadable history document and starts a new log without touching prior files', async t => {
  const { inbox, paths } = await setup(t)
  await inbox.receive(incoming())
  const path = join(await inbox.folder('photo'), entry.name)
  await writeFile(join(paths.historyDir, 'transfer-history.json'), 'truncated')
  const reopened = await createInbox(paths)
  const [backup] = await readdir(paths.historyDir)
  assert.match(backup, /\.bak$/)
  assert.equal(await readFile(join(paths.historyDir, backup), 'utf8'), 'truncated')
  await reopened.receive(incoming())
  assert.equal((await reopened.list()).total, 1)
  assert.deepEqual(await readFile(path), Buffer.of(1, 2, 3, 4))
})
