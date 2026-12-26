import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync } from 'fflate'
import { archiveName, createTransferArchive } from '../web/src/data/transferArchive.ts'

async function entries(archive) {
  return unzipSync(new Uint8Array(await archive.arrayBuffer()))
}

test('archive names use the local date and time with no filename separators', () => {
  assert.equal(archiveName(new Date(2026, 0, 9, 3, 4, 5)), 'Shijian-2026-01-09-030405.zip')
})

test('a multi-chunk binary, Chinese text and empty files round-trip together', async () => {
  const binary = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => i % 256)
  const progress = []
  const archive = await createTransferArchive([
    new File([binary], '视频.bin'),
    new File(['事间 📅'], '记录.txt'),
    new File([], '空', { lastModified: 0 }),
  ], value => progress.push(value))
  assert.equal(archive.type, 'application/zip')
  assert.match(archive.name, /^Shijian-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/)
  const files = await entries(archive)
  assert.deepEqual(files['视频.bin'], binary)
  assert.equal(new TextDecoder().decode(files['记录.txt']), '事间 📅')
  assert.equal(files['空'].length, 0)
  assert.equal(progress[0], 0)
  assert.equal(progress.at(-1), 1)
  assert.ok(progress.length > 3)
  assert.ok(progress.slice(1).every((value, i) => value > progress[i]))
})

test('entry names are flat, safe, and unique even on case-insensitive filesystems', async () => {
  const input = ['a.txt', 'a (2).txt', '../a.txt', '..\\A.txt', 'nul.txt', 'x:y', '..', '.env', '.env']
  const expected = ['a.txt', 'a (2).txt', 'a (3).txt', 'A (4).txt', '_nul.txt', 'x_y', 'file', '.env', '.env (2)']
  const archive = await createTransferArchive(input.map((name, i) => new File([Uint8Array.of(i)], name)))
  const files = await entries(archive)
  assert.deepEqual(Object.keys(files), expected)
  expected.forEach((name, i) => assert.deepEqual(files[name], Uint8Array.of(i)))
})

test('an all-empty batch completes and an empty selection is rejected', async () => {
  const progress = []
  const archive = await createTransferArchive([new File([], '1'), new File([], '2')], value => progress.push(value))
  assert.deepEqual(Object.keys(await entries(archive)), ['1', '2'])
  assert.deepEqual(progress, [0, 1])
  await assert.rejects(createTransferArchive([]), RangeError)
})

test('cancelling before or during packaging rejects with no completion event', async () => {
  const files = [new File([new Uint8Array(3 * 1024 * 1024)], 'file')]
  const controller = new AbortController()
  const progress = []
  await assert.rejects(createTransferArchive(files, value => {
    progress.push(value)
    if (value > 0) controller.abort()
  }, controller.signal), { name: 'AbortError' })
  assert.ok(progress.at(-1) < 1)
  await assert.rejects(createTransferArchive(files, undefined, controller.signal), { name: 'AbortError' })
})
