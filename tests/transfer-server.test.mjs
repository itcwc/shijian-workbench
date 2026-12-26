import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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
  const server = await createTransferServer({ root, storageDir, localOnly })
  t.after(async () => {
    await server.close()
    assert.deepEqual(await readdir(storageDir), ['dist', 'private.js'])
    await rm(storageDir, { recursive: true })
  })
  const origin = new URL(server.url).origin
  const create = () => fetch(origin + prefix + 'session', {
    method: 'POST', headers: { origin, 'X-Transfer-Role': 'host' },
  }).then(res => res.json())
  return { origin, create }
}

function client(origin, token, role) {
  return (route, method = 'GET', body, filename = name) => fetch(origin + prefix + route, {
    method, body, headers: {
      origin, Authorization: 'Bearer ' + token, 'X-Transfer-Role': role,
      'X-File-Name': encodeURIComponent(filename),
    },
  })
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

test('desktop and phone exchange ZIPs both ways and clean up the session', async t => {
  const { origin, create } = await setup(t, false)
  const { token, origins } = await create()
  const phoneOrigin = origins[0] ?? origin
  const host = client(origin, token, 'host')
  const guest = client(phoneOrigin, token, 'guest')
  if (origins.length) {
    assert.equal((await fetch(phoneOrigin)).status, 200)
    assert.deepEqual(await (await fetch(phoneOrigin + prefix + 'status')).json(), { host: false })
    assert.equal((await client(phoneOrigin, token, 'host')('session', 'POST')).status, 403)
  }
  assert.equal((await (await host('files')).json()).paired, false)
  assert.equal((await (await guest('files')).json()).paired, true)
  for (const [sender, receiver, from] of [[host, guest, 'host'], [guest, host, 'guest']]) {
    const response = await sender('files', 'POST', zip)
    assert.equal(response.status, 201)
    const meta = await response.json()
    assert.equal(meta.from, from)
    assert.equal(meta.size, zip.length)
    assert.equal(meta.name, name)
    assert.deepEqual((await (await receiver('files')).json()).files, [meta])
    const route = 'files/' + meta.id
    const download = await receiver(route)
    assert.equal(download.headers.get('content-type'), 'application/zip')
    assert.ok(download.headers.get('content-disposition').endsWith(encodeURIComponent(name)))
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), zip)
    if (from === 'host') assert.equal((await guest(route, 'DELETE')).status, 403)
    assert.equal((await sender(route, 'DELETE')).status, 204)
    assert.equal((await receiver(route)).status, 404)
  }
  await guest('files', 'POST', zip)
  assert.equal((await host('session', 'DELETE')).status, 204)
  assert.equal((await guest('files')).status, 401)
  if (origins.length) assert.equal((await fetch(phoneOrigin)).status, 403)
})

test('malformed names, non-ZIP data and oversized uploads never become downloads', async t => {
  const { origin, create } = await setup(t)
  const { token } = await create()
  const guest = client(origin, token, 'guest')
  assert.equal((await guest('files', 'POST', zip, '../escaped.zip')).status, 400)
  assert.equal((await guest('files', 'POST', zip, 'oops.html')).status, 400)
  assert.equal((await guest('files', 'POST', Buffer.alloc(128))).status, 400)
  assert.equal(await rawStatus(origin, prefix + 'files', 'POST', {
    Authorization: 'Bearer ' + token, 'X-Transfer-Role': 'guest', 'X-File-Name': 'big.zip',
    'Content-Length': 514 * 1024 ** 2 + 1,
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
  const headers = {
    Authorization: 'Bearer ' + token, 'X-Transfer-Role': 'guest', 'X-File-Name': 'pending.zip',
    'Content-Length': 514 * 1024 ** 2,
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
      req.write(zip)
    })
  }
  assert.equal(await rawStatus(origin, prefix + 'files', 'POST', headers), 507)
  assert.deepEqual((await (await host('files')).json()).files, [])
  assert.equal((await host('session', 'DELETE')).status, 204)
})
