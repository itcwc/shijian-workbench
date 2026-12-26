import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createTransferServer } from '../desktop/transfer-server.cjs'

// A ZIP containing a.txt with the bytes "ok".
const zip = Buffer.from('UEsDBBQAAAAIAKOCml1H3dx5BAAAAAIAAAAFAAAAYS50eHTLzwYAUEsBAhQAFAAAAAgAo4KaXUfd3HkEAAAAAgAAAAUAAAAAAAAAAAAAAAAAAAAAAGEudHh0UEsFBgAAAAABAAEAMwAAACcAAAAAAA==', 'base64')
const prefix = '/api/transfer/'
const name = '照片 2026-12-26.zip'

async function setup(t, localOnly = true) {
  const storageDir = await mkdtemp(join(tmpdir(), 'shijian-test-'))
  const root = join(storageDir, 'dist')
  await mkdir(join(root, 'assets'), { recursive: true })
  await writeFile(join(root, 'index.html'), 'workbench')
  await writeFile(join(root, 'assets', 'demo.js'), 'const demo = true')
  await writeFile(join(storageDir, 'private.js'), 'private')
  const inboxDir = join(storageDir, 'downloads')
  const opened = []
  const server = await createTransferServer({
    root, storageDir, localOnly, inboxDir,
    historyDir: join(storageDir, 'profile'), openFolder: dir => opened.push(dir),
  })
  t.after(async () => {
    await server.close()
    assert.deepEqual((await readdir(storageDir)).filter(f => f.startsWith('shijian-transfer-')), [])
    await rm(storageDir, { recursive: true })
  })
  const origin = new URL(server.url).origin
  const create = () => fetch(origin + prefix + 'session', {
    method: 'POST', headers: { origin, 'X-Transfer-Role': 'host' },
  }).then(res => res.json())
  return { origin, create, opened, storageDir, inboxDir }
}

function client(origin, token, role) {
  return (route, method = 'GET', body, filename = name, entries = [{ name: 'a.txt', size: 2 }]) => {
    const header = Buffer.from(JSON.stringify(entries))
    return fetch(origin + prefix + route, {
      method, body: body && Buffer.concat([header, body]), headers: {
        origin, Authorization: 'Bearer ' + token, 'X-Transfer-Role': role,
        'X-File-Name': encodeURIComponent(filename),
        'X-Manifest-Bytes': String(header.length),
      },
    })
  }
}

// Send headers independently of fetch's URL and Content-Length normalization.
function rawStatus(origin, path, method = 'GET', headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(origin, { path, method, headers, agent: false }, res => {
      res.resume()
      resolve(res.statusCode)
    })
    req.on('error', reject)
    req.end()
  })
}

test('static assets, host validation and session authorization', async t => {
  const { origin, create } = await setup(t)
  assert.equal(await (await fetch(origin + '/?view=transfer')).text(), 'workbench')
  assert.match((await fetch(origin + '/assets/demo.js')).headers.get('content-type'), /javascript/)
  assert.equal(await rawStatus(origin, '/../private.js'), 404)
  assert.equal(await rawStatus(origin, '/assets/%2e%2e%2fprivate.js'), 404)
  assert.equal(await rawStatus(origin, '/', 'GET', { Host: 'untrusted.invalid' }), 403)
  assert.deepEqual(await (await fetch(origin + prefix + 'status')).json(), { host: true })
  for (const headers of [
    { origin }, { origin, 'X-Transfer-Role': 'guest' }, { 'X-Transfer-Role': 'host' },
    { origin: 'http://untrusted.invalid', 'X-Transfer-Role': 'host' },
  ]) assert.equal(await rawStatus(origin, prefix + 'session', 'POST', headers), 403)
  const { token, origins } = await create()
  assert.deepEqual(origins, [])
  const host = client(origin, token, 'host')
  assert.equal((await client(origin, 'incorrect', 'host')('files')).status, 401)
  assert.equal((await client(origin, token, 'guest')('session', 'DELETE')).status, 403)
  assert.equal((await host('files')).status, 200)
  const next = await create()
  assert.notEqual(next.token, token)
  assert.equal((await host('files')).status, 401)
})

test('phone receives temporary ZIPs and cannot read local paths, file history or saved originals', async t => {
  const { origin, create, opened, inboxDir, storageDir } = await setup(t, false)
  const { token, origins } = await create()
  const phoneOrigin = origins[0] ?? origin
  const host = client(origin, token, 'host')
  const guest = client(phoneOrigin, token, 'guest')
  if (origins.length) {
    assert.equal((await fetch(phoneOrigin)).status, 200)
    assert.deepEqual(await (await fetch(phoneOrigin + prefix + 'status')).json(), { host: false })
    assert.equal((await client(phoneOrigin, token, 'host')('session', 'POST')).status, 403)
    assert.equal((await client(phoneOrigin, token, 'host')('history')).status, 403)
    assert.equal((await client(phoneOrigin, token, 'host')('folder', 'POST')).status, 403)
  }
  assert.equal((await (await host('files')).json()).paired, false)
  assert.equal((await (await guest('files')).json()).paired, true)
  assert.equal((await guest('history')).status, 403)
  assert.equal((await guest('folder', 'POST')).status, 403)
  assert.equal(await rawStatus(origin, prefix + 'folder', 'POST', { 'X-Transfer-Role': 'host' }), 403)
  assert.equal((await host('folder', 'POST')).status, 204)
  assert.deepEqual(opened, [inboxDir])
  const incoming = await guest('files', 'POST', Buffer.from('hello!'), '', [
    { name: '照片.txt', size: 5 }, { name: '照片.txt', size: 1 }, { name: 'empty', size: 0 },
  ])
  assert.equal(incoming.status, 201)
  const receipt = await incoming.json()
  assert.equal(receipt.count, 3)
  assert.equal(receipt.folder, undefined)
  const tmp = (await readdir(storageDir)).find(dir => dir.startsWith('shijian-transfer-'))
  assert.deepEqual(await readdir(join(storageDir, tmp)), [])
  assert.deepEqual((await (await guest('files')).json()).files, [])
  assert.equal((await guest('files/' + receipt.id)).status, 404)
  assert.equal((await guest('files/' + receipt.id, 'DELETE')).status, 404)
  assert.equal((await guest('folder/' + receipt.id, 'POST')).status, 403)
  assert.equal((await host('folder/' + receipt.id, 'POST')).status, 204)
  const local = client(origin, '', 'host')
  const before = await (await local('history?limit=2')).json()
  assert.equal(before.total, 3)
  assert.deepEqual(before.items.map(e => [e.name, e.status]), [['照片.txt', 'present'], ['照片 (2).txt', 'present']])
  assert.equal(opened[1], join(inboxDir, before.items[0].folder))
  assert.equal(await readFile(join(opened[1], '照片.txt'), 'utf8'), 'hello')
  assert.equal(await readFile(join(opened[1], '照片 (2).txt'), 'utf8'), '!')
  const response = await host('files', 'POST', zip)
  assert.equal(response.status, 201)
  const meta = await response.json()
  assert.equal(meta.size, zip.length)
  assert.equal(meta.name, name)
  assert.deepEqual((await (await guest('files')).json()).files, [meta])
  const route = 'files/' + meta.id
  const download = await guest(route)
  assert.equal(download.headers.get('content-type'), 'application/zip')
  assert.ok(download.headers.get('content-disposition').endsWith(encodeURIComponent(name)))
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), zip)
  assert.equal((await guest(route, 'DELETE')).status, 403)
  assert.equal((await host(route, 'DELETE')).status, 204)
  assert.equal((await guest(route)).status, 404)
  assert.equal((await host('files', 'POST', zip)).status, 201)
  assert.equal((await host('session', 'DELETE')).status, 204)
  assert.equal((await guest('files')).status, 401)
  if (origins.length) assert.equal((await fetch(phoneOrigin)).status, 403)
  assert.equal(await readFile(join(opened[1], '照片.txt'), 'utf8'), 'hello')
  await rm(join(opened[1], '照片 (2).txt'))
  const after = await (await local('history')).json()
  assert.deepEqual(after.items.map(e => e.status), ['expired', 'removed', 'present', 'missing', 'present'])
  assert.equal((await local('folder/' + receipt.id, 'POST')).status, 204)
  assert.equal((await local('history?limit=500')).status, 400)
})

test('malformed names, non-ZIP data and oversized uploads never become downloads', async t => {
  const { origin, create } = await setup(t)
  const { token } = await create()
  const guest = client(origin, token, 'guest')
  const host = client(origin, token, 'host')
  assert.equal((await host('files', 'POST', zip, '../escaped.zip')).status, 400)
  assert.equal((await host('files', 'POST', zip, 'oops.html')).status, 400)
  assert.equal((await host('files', 'POST', Buffer.alloc(128))).status, 400)
  assert.equal((await guest('files', 'POST', Buffer.from('bad length'))).status, 400)
  assert.equal((await guest('files', 'POST', Buffer.from('ok'), '', [])).status, 400)
  assert.equal((await guest('files', 'POST', Buffer.from('ok'), '', [{ name: 'a', size: -1 }])).status, 400)
  assert.equal(await rawStatus(origin, prefix + 'files', 'POST', {
    Authorization: 'Bearer ' + token, 'X-Transfer-Role': 'guest', 'X-File-Name': 'big.zip',
    'X-Manifest-Bytes': 25, 'Content-Length': 514 * 1024 ** 2 + 1,
  }), 413)
  assert.deepEqual((await (await guest('files')).json()).files, [])
})

test('routine polling does not extend an idle session', async t => {
  const { origin, create } = await setup(t)
  const { token } = await create()
  const guest = client(origin, token, 'guest')
  const { expiresAt } = await (await guest('files')).json()
  let now = expiresAt - 50
  t.mock.method(Date, 'now', () => now)
  assert.equal((await (await guest('files')).json()).expiresAt, expiresAt)
  now = expiresAt + 1
  assert.equal((await guest('files')).status, 401)
})

test('pending uploads reserve disk space, stay hidden and are cancelled on session close', async t => {
  const { origin, create } = await setup(t)
  const { token } = await create()
  const host = client(origin, token, 'host')
  const header = Buffer.from('[{"name":"a.txt","size":2}]')
  const headers = {
    Authorization: 'Bearer ' + token, 'X-Transfer-Role': 'host', 'X-File-Name': 'pending.zip',
    'X-Manifest-Bytes': header.length, 'Content-Length': 514 * 1024 ** 2 + header.length,
  }
  // Reserve three slots without allocating large files. Each 100 Continue
  // response means Node has handed the upload to the HTTP handler.
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve, reject) => {
      const req = request(origin + prefix + 'files', {
        method: 'POST', headers: { ...headers, Expect: '100-continue' },
      })
      req.on('error', reject)
      req.on('continue', resolve)
      req.write(Buffer.concat([header, zip]))
    })
  }
  assert.equal(await rawStatus(origin, prefix + 'files', 'POST', headers), 507)
  assert.deepEqual((await (await host('files')).json()).files, [])
  assert.equal((await host('session', 'DELETE')).status, 204)
})
