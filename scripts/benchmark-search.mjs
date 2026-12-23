import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import { counts, fixture } from '../src/testing/fixtures.ts'
import { seedMedia } from './seed-media.mjs'
import { instrument, queries, search } from './search-samples.mjs'

const sizes = process.env.SIZES?.split(',') ?? Object.keys(counts)
const layouts = (process.env.LAYOUTS || 'spread,dense').split(',')
const runs = Number(process.env.RUNS || 5)
const dir = process.env.RESULTS || 'docs/performance/runs'
if (!Number.isSafeInteger(runs) || runs < 1) throw Error('RUNS must be a positive integer')
for (const size of sizes) if (!Object.hasOwn(counts, size)) throw Error(`Unknown size: ${size}`)
for (const layout of layouts)
  if (!['spread', 'dense'].includes(layout)) throw Error(`Unknown layout: ${layout}`)

function observeScene() {
  const visible = (el) => {
    const b = el.getBoundingClientRect()
    return b.x < innerWidth && b.y < innerHeight && b.bottom > 0 && b.right > 0
  }
  const cards = [...document.querySelectorAll('[data-card]')]
  const paths = [...document.querySelectorAll('.react-flow__edge-path')]
  const long = []
  const record = (entries) => {
    for (const { startTime, duration } of entries) long.push({ startTime, duration })
  }
  const observer = new PerformanceObserver((list) => record(list.getEntries()))
  observer.observe({ type: 'longtask' })
  window.finishSearch = () => {
    record(observer.takeRecords())
    observer.disconnect()
    return long
  }
  return {
    mounted: cards.length,
    visible: cards.filter(visible).length,
    edges: paths.length,
    intersectingPathBounds: paths.filter(visible).length,
    editors: document.querySelectorAll('.tiptap').length,
    images: document.images.length,
    visibleImages: [...document.images].filter(visible).length,
    previews: window.previewStats(),
    dpr: devicePixelRatio,
  }
}

async function run(browser, plan, cases) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  const samples = { search: [] }
  const result = { samples, errors }
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  try {
    await page.goto('http://127.0.0.1:4185/?cull=tree')
    await page.waitForSelector('.welcome h1')
    result.dataset = await seedMedia(page, plan)
    const start = performance.now()
    await page.reload()
    await page.waitForSelector('[data-card]')
    result.reload = performance.now() - start
    await page.waitForSelector('article img')
    await page.waitForFunction(() => !window.previewStats().running)
    result.ready = performance.now() - start
    await page.keyboard.press('Control+k')
    const input = page.getByLabel('Search thoughts', { exact: true })
    await input.evaluate(instrument)
    // Each fresh context needs its own index warm-up, independent of the discarded run.
    samples.prime = await search(input, ['prime', 'Group 1'])
    if (samples.prime.error) throw Error(samples.prime.error)
    samples.counts = await page.evaluate(observeScene)
    for (const test of cases) {
      const sample = await search(input, test)
      samples.search.push(sample)
      if (sample.error) errors.push(`${sample.query}: ${sample.error}`)
    }
    samples.long = await page.evaluate(() => window.finishSearch())
    if (!errors.length) {
      const ms = samples.search.map((s) => s.ms).sort((a, b) => a - b)
      const percentile = (p) => ms[Math.ceil(ms.length * p) - 1]
      result.summary = { search: { p50: percentile(0.5), p95: percentile(0.95) } }
    }
  } catch (error) {
    errors.push(String(error))
  } finally {
    await page.close()
  }
  return result
}

mkdirSync(dir, { recursive: true })
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const meta = {
  build: hash('dist/index.html'),
  lock: hash('bun.lock'),
  cpu: os.cpus()[0].model,
  cores: os.cpus().length,
  ram: os.totalmem(),
  os: os.release(),
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  viewport: [1440, 900],
  cull: 'tree',
  media: true,
  runs,
  sequence: 1,
  timing: 'Input event to current data-query (dom), then double rAF paint proxy (ms); nearest rank',
}
const server = await preview({ preview: { host: '127.0.0.1', port: 4185, strictPort: true } })
let browser
try {
  browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
  })
  for (const size of sizes)
    for (const layout of layouts) {
      const plan = fixture(size, layout === 'dense')
      const cases = queries(plan)
      const { seed, version } = plan
      const report = {
        meta: { ...meta, browser: browser.version(), size, layout, seed, version },
        results: [],
      }
      for (let i = 0; i <= runs; i++) {
        const data = await run(browser, plan, cases)
        if (i === 0) report.warmup = data
        else report.results.push(data)
        writeFileSync(`${dir}/v1-search-${size}-${layout}-tree.json`, JSON.stringify(report))
        console.log(size, layout, i, data.summary, data.errors)
        if (data.errors.length) throw Error(`Search failed: ${size} ${layout} run ${i}`)
      }
    }
} finally {
  await browser?.close()
  await server.close()
}
