import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./page-server.mjs', import.meta.url))
const PAGE = { id: '0b6f9a52-3c1e-4d7a-9f0e-2a8b5c4d6e10', status: 'draft', draftVersion: 3, publicationVersion: 0, previewUrl: 'https://example.test/preview' }

// A stand-in for the PicGo app server. `mode`: 'pages' (has page routes), 'old' (no page routes), 'secret' (needs
// Bearer s3cret), 'signed-out' (page routes answer PAGE_LOGIN_REQUIRED).
async function fakeApp (t, mode) {
  const requests = []
  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const url = new URL(req.url, 'http://x')
      const text = Buffer.concat(chunks).toString('utf8')
      requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body: text ? JSON.parse(text) : undefined })
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
      if (url.pathname === '/heartbeat') return send(200, { success: true, result: 'alive' })
      if (url.pathname === '/upload') return send(200, { success: true, result: ['https://img.example.test/cover.png'] })
      if (!url.pathname.startsWith('/page/') || mode === 'old') return send(404, { success: false, message: 'not found' })
      if (req.headers.origin) return send(403, { success: false, code: 'ORIGIN_NOT_ALLOWED', message: 'origin' })
      if (mode === 'secret' && req.headers.authorization !== 'Bearer s3cret') return send(401, { success: false, message: 'Unauthorized' })
      if (mode === 'signed-out') return send(401, { success: false, code: 'PAGE_LOGIN_REQUIRED', message: 'Sign in to PicGo Cloud' })
      const body = text ? JSON.parse(text) : {}
      if (body.uploader === 'nope') return send(400, { success: false, code: 'UNKNOWN_UPLOADER', message: 'Unknown uploader "nope". Available: github, smms' })
      if (url.pathname === '/page/save') return send(200, { success: true, result: { page: PAGE, uploaded: [], cached: [], failed: [{ path: 'big.mp4' }], missing: [] } })
      if (url.pathname === '/page/publish') {
        if (body.expectedDraftVersion !== PAGE.draftVersion) return send(409, { success: false, code: 'PAGE_DRAFT_CONFLICT', message: 'conflict', details: { draftVersion: 3 } })
        return send(200, { success: true, result: { markdownPath: null, page: { ...PAGE, status: 'online' }, cacheWindowSeconds: null } })
      }
      if (url.pathname === '/page/status') return send(404, { success: false, code: 'PAGE_NOT_BOUND', message: 'not bound', details: { path: url.searchParams.get('path') } })
      return send(200, { success: true, result: { items: [PAGE], total: 1 } })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { port: server.address().port, requests }
}

function run (args, { cwd, env = {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: { ...process.env, PICGO_SERVER_SECRET: '', ...env }, windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (c) => { stdout += c })
    child.stderr.on('data', (c) => { stderr += c })
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

function workspace (t) {
  const cwd = mkdtempSync(join(tmpdir(), 'picgo-page-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'post.md'), '# Post\n\n![](./cover.png)\n')
  writeFileSync(join(cwd, 'cover.png'), 'png')
  return cwd
}

test('probes, saves and publishes through the app with absolute paths and no Origin header', async (t) => {
  const cwd = workspace(t)
  const app = await fakeApp(t, 'pages')
  const port = ['--port', String(app.port)]

  const probe = await run(['probe', ...port], { cwd })
  assert.equal(probe.status, 0, probe.stderr)
  assert.equal(JSON.parse(probe.stdout).pages, true)

  const save = await run(['save', 'post.md', '--cover', 'cover.png', '--title', 'Post', ...port], { cwd })
  assert.equal(save.status, 0, save.stderr)
  assert.deepEqual(JSON.parse(save.stdout).failed, [{ path: 'big.mp4' }])
  const saveRequest = app.requests.find((r) => r.path === '/page/save')
  assert.deepEqual(saveRequest.body, { path: join(cwd, 'post.md'), title: 'Post', cover: join(cwd, 'cover.png') })

  const scan = await run(['scan', 'post.md', '--uploader', 'github', '--configName', 'Work Images', ...port], { cwd })
  assert.equal(scan.status, 0, scan.stderr)
  assert.deepEqual(app.requests.at(-1).body, { path: join(cwd, 'post.md'), uploader: 'github', configName: 'Work Images' })

  const publish = await run(['publish', PAGE.id, '--expected-draft-version', '3', ...port], { cwd })
  assert.equal(publish.status, 0, publish.stderr)
  assert.equal(JSON.parse(publish.stdout).page.status, 'online')

  const upload = await run(['upload', 'cover.png', ...port], { cwd })
  assert.equal(upload.status, 0, upload.stderr)
  assert.deepEqual(JSON.parse(upload.stdout), [{ imgUrl: 'https://img.example.test/cover.png' }])
  assert.deepEqual(app.requests.at(-1).body, { list: [join(cwd, 'cover.png')] })

  for (const r of app.requests) assert.equal(r.headers.origin, undefined)
})

test('prints page errors like the CLI and exits 1', async (t) => {
  const cwd = workspace(t)
  const app = await fakeApp(t, 'pages')
  const conflict = await run(['publish', PAGE.id, '--expected-draft-version', '1', '--port', String(app.port)], { cwd })
  assert.equal(conflict.status, 1)
  assert.deepEqual(JSON.parse(conflict.stderr), { error: { code: 'PAGE_DRAFT_CONFLICT', message: 'conflict', details: { draftVersion: 3 } }, status: 409 })

  const target = await run(['scan', 'post.md', '--uploader', 'nope', '--port', String(app.port)], { cwd })
  assert.equal(target.status, 1)
  assert.deepEqual(JSON.parse(target.stderr).error.code, 'UNKNOWN_UPLOADER')

  const status = await run(['status', 'post.md', '--port', String(app.port)], { cwd })
  assert.equal(status.status, 1)
  assert.equal(JSON.parse(status.stderr).error.code, 'PAGE_NOT_BOUND')
})

test('tells apart a missing app, an old app, a server secret and a signed-out app', async (t) => {
  const cwd = workspace(t)
  const free = http.createServer()
  await new Promise((resolve) => free.listen(0, '127.0.0.1', resolve))
  const unusedPort = free.address().port
  await new Promise((resolve) => free.close(resolve))
  assert.equal((await run(['probe', '--port', String(unusedPort)], { cwd })).status, 2)

  const old = await fakeApp(t, 'old')
  assert.equal((await run(['scan', 'post.md', '--port', String(old.port)], { cwd })).status, 4)

  const secret = await fakeApp(t, 'secret')
  assert.equal((await run(['probe', '--port', String(secret.port)], { cwd })).status, 3)
  assert.equal((await run(['probe', '--port', String(secret.port)], { cwd, env: { PICGO_SERVER_SECRET: 's3cret' } })).status, 0)

  const signedOut = await fakeApp(t, 'signed-out')
  const probe = await run(['probe', '--port', String(signedOut.port)], { cwd })
  assert.equal(probe.status, 1)
  assert.equal(JSON.parse(probe.stderr).error.code, 'PAGE_LOGIN_REQUIRED')
})

test('rejects bad arguments before contacting the app', async (t) => {
  const cwd = workspace(t)
  assert.equal((await run(['save', 'missing.md', '--port', '9'], { cwd })).status, 1)
  assert.equal((await run(['save', 'post.md', '--page', PAGE.id, '--new-page', '--port', '9'], { cwd })).status, 1)
  assert.equal((await run(['publish', '--port', '9'], { cwd })).status, 1)
})
