import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { compileFunction } from 'node:vm'
import { build } from 'esbuild'

// Each test gets fresh Vue stores and isolated storage. No browser profile or disk database.
const { outputFiles } = await build({
  stdin: {
    contents: ['taskImages', 'taskStore', 'taskEditor', 'taskBackup', 'theme']
      .map(name => "export * from './" + name + ".ts'").join('\n'),
    resolveDir: fileURLToPath(new URL('../web/src/data/', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['vue'],
})
const load = compileFunction(outputFiles[0].text, ['module', 'require', 'document', 'location', 'localStorage', 'indexedDB'])
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const id = '389fb955-93bd-4a76-b36b-33a4445ccbe1'
const task = { id: 'sample', title: '清单', content: 'Notes', color: 'primary', done: false, pinned: true, createdAt: '2026-12-01' }
const v1 = { format: 'workbench-backup', version: 1, tasks: [task] }
const v2 = { ...v1, version: 2, theme: 'dark', tasks: [{ ...task, screenshots: [id] }], images: { [id]: png } }

function setup() {
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (key === this.failKey) throw new Error('Storage full')
      values.set(key, value)
    },
  }
  // Model only the requests used by taskImages. Apply each transaction as a batch.
  const images = new Map()
  const db = {
    transaction(_, mode) {
      const operations = []
      const store = {
        add: (data, key) => operations.push(() => images.set(key, data)),
        delete: key => operations.push(() => images.delete(key)),
        get(key) {
          const request = {}
          operations.push(() => { request.result = images.get(key); request.onsuccess() })
          return request
        },
      }
      const tx = { objectStore: () => store, abort: () => { tx.error = new Error('Aborted') } }
      queueMicrotask(() => {
        if (db.full && mode === 'readwrite') tx.abort()
        if (tx.error) return tx.onabort()
        for (const run of operations) run()
        tx.oncomplete()
      })
      return tx
    },
  }
  const indexedDB = {
    open() {
      const request = { result: db }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  }
  const mod = { exports: {} }
  load(mod, createRequire(import.meta.url), { documentElement: {}, querySelector: () => null }, { search: '' }, storage, indexedDB)
  const app = mod.exports
  const parse = data => app.parseTaskBackup(JSON.stringify(data))
  return { ...app, db, images, storage, parse }
}

test('version 1 and text-only OCR edits need no attachment storage', async () => {
  const app = setup()
  app.db.full = true
  await app.importWithImages(app.parse(v1))
  const draft = app.beginDraft(app.tasks.value[0])
  app.appendToDraft(draft, { text: '识别出的文字' })
  await app.saveDraft(draft)
  const backup = JSON.parse(await app.exportWithImages(app.tasks.value))
  assert.equal(backup.version, 1)
  assert.equal('images' in backup, false)
  assert.deepEqual(backup.tasks, [{ ...task, content: 'Notes\n\n识别出的文字' }])
  assert.equal(app.images.size, 0)
})

test('an open task dialog keeps desktop edits to other fields while attaching screenshots', async () => {
  const app = setup()
  app.commitTasks([task])
  const draft = app.beginDraft(app.tasks.value[0])
  app.appendToDraft(draft, { image: png, text: 'OCR' })
  app.commitTasks([{ ...task, title: 'Desktop title', done: true }])
  await app.saveDraft(draft)
  const [saved] = app.loadTasks()
  assert.equal(saved.title, 'Desktop title')
  assert.equal(saved.content, 'Notes\n\nOCR')
  assert.equal(saved.done, true)
  assert.equal(app.images.get(saved.screenshots[0]), png)

  const second = app.beginDraft(saved)
  second.title = 'Dialog title'
  app.commitTasks([{ ...saved, content: 'Desktop notes' }])
  await app.saveDraft(second)
  assert.deepEqual(app.loadTasks(), [{ ...saved, title: 'Dialog title', content: 'Desktop notes' }])
})

test('divergent edits to the same field block saving and roll back new images', async () => {
  for (const field of ['title', 'content']) {
    const app = setup()
    app.commitTasks([task])
    const draft = app.beginDraft(app.tasks.value[0])
    draft[field] = 'Dialog'
    app.appendToDraft(draft, { image: png, text: '' })
    app.commitTasks([{ ...task, [field]: 'Desktop' }])
    await assert.rejects(app.saveDraft(draft), app.TaskChangedError)
    assert.equal(app.loadTasks()[0][field], 'Desktop')
    assert.equal(app.images.size, 0)
    draft[field] = 'Desktop'
    await app.saveDraft(draft)
    assert.equal(app.loadTasks()[0][field], 'Desktop')
  }
})

test('new screenshots and OCR text round-trip in version 2 with fresh IDs and clean metadata', async () => {
  const app = setup()
  app.commitTasks([])
  const draft = app.beginDraft()
  draft.title = '  Capture  '
  app.appendToDraft(draft, { image: png, text: 'First' })
  app.appendToDraft(draft, { image: png, text: 'Second' })
  await app.saveDraft(draft)
  const [saved] = app.loadTasks()
  assert.equal(saved.title, 'Capture')
  assert.equal(saved.content, 'First\n\nSecond')
  assert.equal(new Set(saved.screenshots).size, 2)
  assert.ok(!app.storage.getItem(app.TASK_STORAGE_KEY).includes('base64'))
  const backup = JSON.parse(await app.exportWithImages(app.tasks.value))
  assert.equal(backup.version, 2)
  assert.deepEqual(backup.images, Object.fromEntries(saved.screenshots.map(key => [key, png])))
  await app.importWithImages(app.parse({ ...backup, theme: 'dark' }))
  const restored = app.tasks.value[0]
  assert.equal(app.workbenchTheme.value, 'dark')
  assert.equal(restored.content, saved.content)
  assert.ok(restored.screenshots.every(key => !saved.screenshots.includes(key)))
  assert.deepEqual(Object.values(await app.loadImages(restored.screenshots)), [png, png])
  assert.deepEqual([...app.images.keys()], [...restored.screenshots])
})

test('shared references survive an edit and disappear only after the last task releases them', async () => {
  const app = setup()
  await app.importWithImages(app.parse({ ...v2, tasks: [v2.tasks[0], { ...v2.tasks[0], id: 'shared' }] }))
  const draft = app.beginDraft(app.tasks.value[0])
  const [key] = draft.existing.splice(0)
  assert.deepEqual(app.tasks.value[0].screenshots, [key])
  await app.saveDraft(draft)
  assert.equal(app.tasks.value[0].screenshots, undefined)
  assert.equal(app.tasks.value[1].screenshots[0], key)
  assert.equal((await app.loadImages([key]))[key], png)
  await app.importWithImages(app.parse(v1))
  assert.deepEqual(await app.loadImages([key]), {})
})

test('malformed versions, IDs, image types and missing or extra attachments are rejected', async () => {
  const app = setup()
  for (const bad of [
    { version: 3 }, { version: 1 }, { images: undefined }, { images: {} }, { images: [] },
    { images: { [id]: 'data:image/svg+xml;base64,PHN2Zy8+' } }, { images: { [id]: 'not an image' } },
    { images: { [id]: png, extra: png } }, { tasks: [{ ...task, screenshots: ['../invalid'] }] },
  ]) assert.throws(() => app.parse({ ...v2, ...bad }))
  await assert.rejects(app.exportWithImages(v2.tasks))
  await assert.rejects(app.withImages([png, 'oops'], () => {}), /Invalid PNG/)
  assert.equal(app.images.size, 0)
})

test('failed imports roll back the image batch, board and theme without deleting original screenshots', async () => {
  const app = setup()
  await app.importWithImages(app.parse(v2))
  const saved = app.storage.getItem(app.TASK_STORAGE_KEY)
  const images = [...app.images]
  app.storage.failKey = app.TASK_STORAGE_KEY
  await assert.rejects(app.importWithImages(app.parse({ ...v2, theme: 'light' })))
  assert.equal(app.storage.getItem(app.TASK_STORAGE_KEY), saved)
  assert.equal(JSON.stringify(app.tasks.value), saved)
  assert.equal(app.workbenchTheme.value, 'dark')
  assert.deepEqual([...app.images], images)
})

test('database aborts and edits to deleted tasks leave no partial images or phantom tasks', async () => {
  const app = setup()
  app.commitTasks([task])
  const draft = app.beginDraft(app.tasks.value[0])
  app.appendToDraft(draft, { image: png, text: 'OCR' })
  app.db.full = true
  await assert.rejects(app.saveDraft(draft))
  assert.equal(app.tasks.value[0].content, task.content)
  assert.equal(app.images.size, 0)
  app.db.full = false
  app.commitTasks([])
  await assert.rejects(app.saveDraft(draft))
  assert.equal(app.tasks.value.length, 0)
  assert.equal(app.images.size, 0)
})
