#!/usr/bin/env node
// page-server.mjs — run PicGo Cloud page commands through the running PicGo desktop app's local server
// (default http://127.0.0.1:36677) and print the same JSON as `picgo cloud page <command>`.
//
// The app saves pages with its own login and image host, and uploads media through its normal upload flow. Apps
// older than 3.1.0 have no page routes and answer 404 with no error code; the caller then uses the picgo CLI.
//
// The server refuses page requests that carry an Origin header (browser pages). This script uses node:http, which
// sends none; never call these routes from a browser. Zero dependencies; Node >= 18.
//
// Usage:
//   node page-server.mjs probe
//   node page-server.mjs scan <file> [--cover <file-or-url>] [--page <id> | --new-page] [upload target]
//   node page-server.mjs save <file> [--title <text>] [--cover <file-or-url> | --no-cover] [--page <id> | --new-page]
//                             [--replace-cloud-draft] [--force-upload] [--no-local-copy] [upload target]
//   node page-server.mjs status <file>
//   node page-server.mjs list [--search <text>] [--limit <n>] [--offset <n>]
//   node page-server.mjs publish <pageId> [--expected-draft-version <n>] [--expected-publication-version <n>]
//   node page-server.mjs withdraw <pageId> [--expected-publication-version <n>]
//   node page-server.mjs upload <file> [file ...]   upload files a page links to (a PDF download, ...) with the app's
//                                                   image host; prints [{ imgUrl, ... }] like `picgo upload --format json`
// Upload target (scan/save, this request only, same as `picgo upload`): --uploader <type> [--configName <name> |
// --configId <id>]. An unknown uploader or configuration is refused with 400 before anything is uploaded.
// Every command also accepts --port <n>, --host <host> and --secret <secret>.
//
// Output: the route's `result` as JSON on stdout. Errors go to stderr; a page error prints
// {"error":{"code","message","details"},"status":<http status>} like the CLI's error JSON.
//
// Exit codes:
//   0  success
//   1  usage error, or the server returned a page error (read error.code)
//   2  PicGo app not running → use the picgo CLI
//   3  the app's server has a secret and none (or a wrong one) was given → pass --secret, or use the picgo CLI
//   4  the app is older than 3.1.0 and has no page routes (404 without an error code) → use the picgo CLI

import http from 'node:http'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 36677
const HEARTBEAT_TIMEOUT_MS = 1500

const EXIT = { OK: 0, ERROR: 1, NO_SERVER: 2, AUTH: 3, NO_PAGES: 4 }

const TARGET_FLAGS = ['--uploader', '--configName', '--configId']

const COMMANDS = {
  probe: { args: [] },
  scan: { args: ['file'], flags: ['--cover', '--page', ...TARGET_FLAGS], switches: ['--new-page'] },
  save: {
    args: ['file'],
    flags: ['--title', '--cover', '--page', ...TARGET_FLAGS],
    switches: ['--new-page', '--no-cover', '--replace-cloud-draft', '--force-upload', '--no-local-copy']
  },
  status: { args: ['file'] },
  list: { args: [], flags: ['--search', '--limit', '--offset'] },
  publish: { args: ['pageId'], flags: ['--expected-draft-version', '--expected-publication-version'] },
  withdraw: { args: ['pageId'], flags: ['--expected-publication-version'] },
  upload: { args: ['file...'] }
}

const COMMON_FLAGS = ['--port', '--host', '--secret']

function fail (code, message) {
  process.stderr.write(message.endsWith('\n') ? message : message + '\n')
  process.exit(code)
}

function usage () {
  const lines = [
    'Usage: node page-server.mjs <command> [options]',
    '  probe                                  check the app has Pages support and is signed in',
    '  scan <file> [--cover <file-or-url>] [--page <id> | --new-page] [target]',
    '  save <file> [--title <t>] [--cover <file-or-url> | --no-cover] [--page <id> | --new-page]',
    '              [--replace-cloud-draft] [--force-upload] [--no-local-copy] [target]',
    '  target: --uploader <type> [--configName <name> | --configId <id>] (this request only)',
    '  status <file>',
    '  list [--search <text>] [--limit <n>] [--offset <n>]',
    '  publish <pageId> [--expected-draft-version <n>] [--expected-publication-version <n>]',
    '  withdraw <pageId> [--expected-publication-version <n>]',
    '  upload <file> [file ...]',
    'Common: --port <n> (default 36677), --host <host>, --secret <secret>'
  ]
  return lines.join('\n') + '\n'
}

// --- Arguments ----------------------------------------------------------------

function parseArgs (argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(usage())
    process.exit(EXIT.OK)
  }
  const spec = COMMANDS[command]
  if (!spec) fail(EXIT.ERROR, `Unknown command: ${command}\n${usage()}`)

  const flags = [...(spec.flags ?? []), ...COMMON_FLAGS]
  const switches = spec.switches ?? []
  const opts = { command, positional: [], values: {}, on: new Set() }
  for (let i = 0; i < rest.length; i++) {
    let arg = rest[i]
    let value
    if (arg.startsWith('--') && arg.includes('=')) {
      value = arg.slice(arg.indexOf('=') + 1)
      arg = arg.slice(0, arg.indexOf('='))
    }
    if (flags.includes(arg)) {
      value ??= rest[++i]
      if (value === undefined || value.trim() === '') fail(EXIT.ERROR, `Missing value for ${arg}`)
      opts.values[arg] = value
    } else if (switches.includes(arg) && value === undefined) {
      opts.on.add(arg)
    } else if (arg.startsWith('--')) {
      fail(EXIT.ERROR, `Unknown option for ${command}: ${arg}`)
    } else {
      opts.positional.push(arg)
    }
  }
  const variadic = spec.args[0]?.endsWith('...')
  if (variadic ? opts.positional.length === 0 : opts.positional.length !== spec.args.length) {
    fail(EXIT.ERROR, `${command} expects ${spec.args.length ? spec.args.map(a => `<${a}>`).join(' ') : 'no arguments'}\n${usage()}`)
  }
  if (opts.values['--page'] && opts.on.has('--new-page')) fail(EXIT.ERROR, 'Use either --page or --new-page, not both.')
  if (opts.values['--cover'] && opts.on.has('--no-cover')) fail(EXIT.ERROR, 'Use either --cover or --no-cover, not both.')
  return opts
}

function integer (opts, flag) {
  const raw = opts.values[flag]
  if (raw === undefined) return undefined
  if (!/^\d+$/.test(raw.trim())) fail(EXIT.ERROR, `${flag} must be a non-negative integer`)
  return Number(raw)
}

// The server has no working directory, so send absolute paths. A relative cover resolves against the current
// directory, the same as the CLI's --cover.
function absoluteFile (file) {
  const abs = path.resolve(file)
  if (!existsSync(abs)) fail(EXIT.ERROR, `File does not exist: ${file}`)
  return abs
}

function cover (opts) {
  if (opts.on.has('--no-cover')) return null
  const value = opts.values['--cover']
  if (value === undefined) return undefined
  return /^https?:\/\//i.test(value) ? value : path.resolve(value)
}

function target (opts) {
  return { uploader: opts.values['--uploader'], configName: opts.values['--configName'], configId: opts.values['--configId'] }
}

// --- Secret -------------------------------------------------------------------
// Priority: --secret flag > .env next to this script > PICGO_SERVER_SECRET env (same as picgo-upload).

function resolveSecret (flagSecret) {
  if (flagSecret) return flagSecret
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '.env')
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath)
    } catch {
      // A malformed .env falls through to the environment variable.
    }
  }
  const fromEnv = process.env.PICGO_SERVER_SECRET
  return fromEnv && fromEnv.trim() !== '' ? fromEnv.trim() : undefined
}

// --- HTTP ---------------------------------------------------------------------
// node:http instead of fetch: no Origin header, and no default response timeout, since a save with many uploads can
// take minutes.

function request (opts, method, route, { query, body, timeout } = {}) {
  const url = new URL(route, `http://${opts.host}:${opts.port}`)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value))
  }
  const payload = body === undefined ? undefined : JSON.stringify(body)
  const headers = {}
  if (payload !== undefined) {
    headers['Content-Type'] = 'application/json'
    headers['Content-Length'] = Buffer.byteLength(payload)
  }
  if (opts.secret) headers.Authorization = `Bearer ${opts.secret}`

  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let data = null
        try {
          data = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, data, text })
      })
      res.on('error', reject)
    })
    if (timeout) req.setTimeout(timeout, () => req.destroy(new Error(`timed out after ${timeout} ms`)))
    req.on('error', reject)
    req.end(payload)
  })
}

async function isAlive (opts) {
  try {
    const res = await request(opts, 'POST', '/heartbeat', { timeout: HEARTBEAT_TIMEOUT_MS })
    return res.status === 200 && res.data?.success === true && res.data?.result === 'alive'
  } catch {
    return false
  }
}

async function call (opts, method, route, init) {
  let res
  try {
    res = await request(opts, method, route, init)
  } catch (e) {
    fail(EXIT.NO_SERVER, `Lost the PicGo app server at http://${opts.host}:${opts.port}: ${e.message}`)
  }
  const code = typeof res.data?.code === 'string' ? res.data.code : undefined
  if (res.status === 200 && res.data?.success === true) return res.data
  if (res.status === 401 && !code) {
    fail(EXIT.AUTH, 'The PicGo app server requires its secret (401). Pass --secret, put PICGO_SERVER_SECRET in a .env ' +
      'beside this script or in the environment, or use the picgo CLI.')
  }
  if (res.status === 404 && !code) {
    fail(EXIT.NO_PAGES, 'This PicGo app is older than 3.1.0 and has no page routes (404). Use the picgo CLI, or update PicGo to 3.1.0 or later.')
  }
  const error = { code: code ?? null, message: res.data?.message || res.text.trim() || `HTTP ${res.status}` }
  if (res.data?.details !== undefined) error.details = res.data.details
  fail(EXIT.ERROR, JSON.stringify({ error, status: res.status }))
}

// --- Commands -----------------------------------------------------------------

function routeFor (opts) {
  const v = opts.values
  const [arg] = opts.positional
  switch (opts.command) {
    case 'probe':
      return ['GET', '/page/list', { query: { limit: 1 } }]
    case 'scan':
      return ['POST', '/page/scan', {
        body: {
          path: absoluteFile(arg),
          pageId: v['--page'],
          newPage: opts.on.has('--new-page') || undefined,
          cover: cover(opts),
          ...target(opts)
        }
      }]
    case 'save':
      return ['POST', '/page/save', {
        body: {
          path: absoluteFile(arg),
          pageId: v['--page'],
          newPage: opts.on.has('--new-page') || undefined,
          title: v['--title'],
          cover: cover(opts),
          replaceCloudDraft: opts.on.has('--replace-cloud-draft') || undefined,
          forceUpload: opts.on.has('--force-upload') || undefined,
          localCopy: opts.on.has('--no-local-copy') ? false : undefined,
          ...target(opts)
        }
      }]
    case 'status':
      return ['GET', '/page/status', { query: { path: absoluteFile(arg) } }]
    case 'list':
      return ['GET', '/page/list', { query: { search: v['--search'], limit: integer(opts, '--limit'), offset: integer(opts, '--offset') } }]
    case 'publish':
      return ['POST', '/page/publish', {
        body: {
          pageId: arg,
          expectedDraftVersion: integer(opts, '--expected-draft-version'),
          expectedPublicationVersion: integer(opts, '--expected-publication-version')
        }
      }]
    case 'withdraw':
      return ['POST', '/page/withdraw', {
        body: { pageId: arg, expectedPublicationVersion: integer(opts, '--expected-publication-version') }
      }]
    case 'upload':
      return ['POST', '/upload', { body: { list: opts.positional.map(absoluteFile) } }]
  }
}

// POST /upload answers { success, result: [urls], items? }; newer apps add items shaped like `picgo upload --format json`.
function uploadItems (data) {
  if (Array.isArray(data.items) && data.items.length > 0) return data.items
  const urls = Array.isArray(data.result) ? data.result.filter((url) => typeof url === 'string' && url !== '') : []
  if (urls.length === 0) fail(EXIT.ERROR, JSON.stringify({ error: { code: null, message: 'Upload reported success but returned no URLs.' } }))
  return urls.map((imgUrl) => ({ imgUrl }))
}

async function main () {
  const opts = parseArgs(process.argv.slice(2))
  opts.host = opts.values['--host'] ?? DEFAULT_HOST
  opts.port = opts.values['--port'] === undefined ? DEFAULT_PORT : integer(opts, '--port')
  opts.secret = resolveSecret(opts.values['--secret'])

  const [method, route, init] = routeFor(opts)
  if (!(await isAlive(opts))) {
    fail(EXIT.NO_SERVER, `The PicGo app is not running at http://${opts.host}:${opts.port}. Use the picgo CLI.`)
  }
  const data = await call(opts, method, route, init)
  let output = data.result
  if (opts.command === 'probe') output = { server: `http://${opts.host}:${opts.port}`, pages: true, signedIn: true }
  if (opts.command === 'upload') output = uploadItems(data)
  process.stdout.write(JSON.stringify(output, null, 2) + '\n')
}

main().catch((e) => fail(EXIT.ERROR, `Unexpected error: ${e?.stack || e?.message || String(e)}`))
