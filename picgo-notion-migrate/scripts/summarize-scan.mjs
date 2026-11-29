#!/usr/bin/env node
// Summarizes the JSON written by `picgo notion scan --json --out <file>` so the agent can show the user what a migration
// would move, and checks the run against the target host's quota when that host is PicGo Cloud.
//
// Usage: node summarize-scan.mjs <scan.json> [--host '<output of picgo get uploader --format json>'] [--json]

import { readFileSync } from 'node:fs'

// PicGo Cloud plan limits, from https://picgo.app/pricing/. Update when the pricing page changes.
const PICGO_CLOUD_PLANS = [
  { name: 'Free', files: 200, bytes: 500 * 1024 ** 2, perFile: 10 * 1024 ** 2, uploadsPerHour: 30 },
  { name: 'Starter', files: 10_000, bytes: 10 * 1024 ** 3, perFile: 32 * 1024 ** 2, uploadsPerHour: 120 * 60 },
  { name: 'Pro', files: 100_000, bytes: 100 * 1024 ** 3, perFile: 100 * 1024 ** 2, uploadsPerHour: 180 * 60 },
  { name: 'Max', files: Infinity, bytes: 1024 ** 4, perFile: 1024 ** 3, uploadsPerHour: 300 * 60 }
]
// Notion's public API allows about 3 requests per second; each migrated image costs 2 (re-read + update).
const IMAGES_PER_HOUR_NOTION = Math.floor((2.5 * 3600) / 2)

const args = process.argv.slice(2)
const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--host')
const hostArg = args.includes('--host') ? args[args.indexOf('--host') + 1] : undefined
const asJson = args.includes('--json')

if (!file) {
  console.error('Usage: node summarize-scan.mjs <scan.json> [--host <uploader json>] [--json]')
  process.exit(2)
}

let items
try {
  items = JSON.parse(readFileSync(file, 'utf8'))
} catch (e) {
  console.error(`Cannot read ${file}: ${e.message}`)
  process.exit(2)
}
if (!Array.isArray(items)) {
  console.error(`${file} is not the output of \`picgo notion scan --json\``)
  process.exit(2)
}

let host
try {
  host = hostArg ? JSON.parse(hostArg).uploader : undefined
} catch {
  host = hostArg
}

const fmt = n => {
  if (n == null) return 'unknown'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return `${n.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

const sized = items.filter(i => typeof i.size === 'number')
const totalBytes = sized.reduce((s, i) => s + i.size, 0)
const largest = sized.reduce((m, i) => Math.max(m, i.size), 0)

const pages = new Map()
for (const i of items) {
  const p = pages.get(i.pageId) ?? { title: i.pageTitle, url: i.pageUrl, count: 0, bytes: 0 }
  p.count++
  p.bytes += i.size ?? 0
  pages.set(i.pageId, p)
}
const topPages = [...pages.values()].sort((a, b) => b.bytes - a.bytes || b.count - a.count).slice(0, 10)

const byExt = {}
for (const i of items) byExt[i.ext || '(none)'] = (byExt[i.ext || '(none)'] ?? 0) + 1
const avif = byExt['.avif'] ?? 0
const movable = items.length - avif
// AVIF images are skipped by the plugin, so they don't count toward the target host's quota.
const movableSized = sized.filter(i => i.ext !== '.avif')
const movableBytes = movableSized.reduce((s, i) => s + i.size, 0)
const movableLargest = movableSized.reduce((m, i) => Math.max(m, i.size), 0)

const notes = []
if (avif > 0) notes.push(`${avif} AVIF image(s) will be skipped: Notion rejects .avif links.`)
if (byExt['.webp']) notes.push(`${byExt['.webp']} WebP image(s) migrate with a warning in the report; Notion displays them.`)
if (sized.length < items.length) notes.push(`${items.length - sized.length} image(s) have no size (scan without --size, or the size lookup failed); totals are a lower bound.`)
const notionHours = movable / IMAGES_PER_HOUR_NOTION
if (notionHours > 0.5) notes.push(`Notion's API rate limit alone means roughly ${notionHours.toFixed(1)} hour(s) for ${movable} images.`)

let cloud
if (host === 'picgo-cloud') {
  const fits = PICGO_CLOUD_PLANS.find(p => movable <= p.files && movableBytes <= p.bytes && movableLargest <= p.perFile)
  const free = PICGO_CLOUD_PLANS[0]
  const freeHours = movable / free.uploadsPerHour
  cloud = { smallestPlanThatFits: fits?.name ?? 'none', freeUploadHours: Number(freeHours.toFixed(1)) }
  if (fits && fits.name !== 'Free') notes.push(`PicGo Cloud Free (200 files, 500 MB) is too small for this run; recommend upgrading to ${fits.name}, see https://picgo.app/pricing/. Existing files on the account also count toward the plan.`)
  else if (!fits) notes.push('This run exceeds every PicGo Cloud plan; split it with --page or use another host.')
  if (freeHours > 1) notes.push(`On PicGo Cloud Free (30 uploads per hour) the uploads alone take about ${freeHours.toFixed(1)} hours; a paid plan uploads 120+ files a minute (https://picgo.app/pricing/). On Free, re-running the command resumes after rate-limit failures.`)
}

const summary = {
  images: items.length,
  movable,
  movableBytes,
  totalBytes,
  total: fmt(totalBytes),
  largest: fmt(largest),
  pages: pages.size,
  topPages: topPages.map(p => ({ title: p.title, url: p.url, images: p.count, size: fmt(p.bytes) })),
  formats: byExt,
  host: host ?? 'unknown',
  picgoCloud: cloud,
  notes
}

if (asJson) {
  console.log(JSON.stringify(summary, null, 2))
} else {
  console.log(`${summary.images} Notion-hosted image(s) on ${summary.pages} page(s), ${summary.total} in total (largest ${summary.largest}).`)
  console.log(`Target host: ${summary.host}`)
  console.log('Pages with the most:')
  for (const p of summary.topPages) console.log(`  ${p.images} image(s), ${p.size}  ${p.title}  ${p.url}`)
  console.log(`Formats: ${Object.entries(byExt).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  for (const n of notes) console.log(`Note: ${n}`)
}
