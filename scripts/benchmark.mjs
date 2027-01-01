import { chromium } from '@playwright/test'
import { preview } from 'vite'
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import os from 'node:os'
import { counts as fixtureCounts, fixture } from '../src/testing/fixtures.ts'
import { seedMedia } from './seed-media.mjs'
import { prepareColdOpen, recovery, traffic } from './benchmark-m4.mjs'
import { startExport } from './benchmark-m6.mjs'
const m6 = process.argv.includes('--m6')
const m4 = m6 || process.env.M4 === '1'
const media = m4 || process.env.MEDIA === '1'
const sizes = process.env.SIZES
  ? process.env.SIZES.split(',')
  : m4
    ? Object.keys(fixtureCounts)
    : ['Small', 'Medium']
const layouts = (process.env.LAYOUTS || 'spread,dense').split(',')
const dir = process.env.RESULTS || 'docs/performance/runs',
  cull = process.env.CULL || 'tree'
const runs = Number(process.env.RUNS || 5),
  duration = Number(process.env.DURATION || 10000)
if (m4) {
  if (!Number.isSafeInteger(runs) || runs < 1 || !Number.isFinite(duration) || duration <= 0)
    throw Error('M4 requires positive RUNS (integer) and DURATION (ms)')
  for (const size of sizes)
    if (!Object.hasOwn(fixtureCounts, size)) throw Error(`Unknown size: ${size}`)
  for (const layout of layouts)
    if (!['spread', 'dense'].includes(layout)) throw Error(`Unknown layout: ${layout}`)
}
const server = await preview({ preview: { host: '127.0.0.1', port: 4185, strictPort: true } })
const url = 'http://127.0.0.1:4185/?cull=' + cull
const browser = await chromium.launch({
  args: m4 ? ['--enable-precise-memory-info'] : [],
  executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
})
mkdirSync(dir, { recursive: true })
const meta = {
  build: createHash('sha256').update(readFileSync('dist/index.html')).digest('hex'),
  cpu: os.cpus()[0].model,
  cores: os.cpus().length,
  ram: os.totalmem(),
  os: os.release(),
  browser: browser.version(),
  viewport: [1440, 900],
  cull,
  seed: 42,
  version: 2,
  duration,
  runs,
  sequence: m6 ? 6 : m4 ? 5 : 4,
  ...(m6 && {
    m6,
    minimap: true,
    export: 'Markdown worker during pan; post to reply includes startup and transfer',
  }),
  ...(m4 && {
    m4,
    lock: createHash('sha256').update(readFileSync('bun.lock')).digest('hex'),
    timing:
      'Frame and paint proxies via rAF; nearest rank. Capture includes Enter, dialog dismissal wait and double rAF.',
    cold: 'Seeded reload bypassing HTTP cache and service worker; navigation-relative ms. Index: first batch to worker FIFO reply. Decode: first blob image.decode().',
    recovery:
      'Heap and preview samples at image stops; retainedHeap after forced GC at start and each return. Bytes, not process memory.',
  }),
  media,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
}
const percentile = (values, p) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] : null
async function run(size, layout, warm) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  if (m4)
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
  await page.goto(url)
  await page.waitForSelector('.welcome h1')
  const plan = fixture(size, layout === 'dense')
  const dataset = media ? await seedMedia(page, plan) : { notes: plan.notes.length }
  if (!media)
    await page.evaluate(async (rows) => {
      const request = indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely')
      const db = await new Promise((resolve) => (request.onsuccess = () => resolve(request.result)))
      const tx = db.transaction(['nodes', 'settings'], 'readwrite')
      const prefs = tx.objectStore('settings').get('local')
      prefs.onsuccess = () => {
        const { activeWorkspaceId: workspaceId, lastCanvasId: canvasId } = prefs.result
        for (const row of rows) {
          const p = { type: 'paragraph', content: [{ type: 'text', text: row.text }] }
          const content = row.check
            ? [
                {
                  type: 'taskList',
                  content: [{ type: 'taskItem', attrs: { checked: false }, content: [p] }],
                },
              ]
            : [p]
          tx.objectStore('nodes').put({
            id: row.id,
            canvasId,
            workspaceId,
            table: 'nodes',
            x: row.x,
            y: row.y,
            width: 240,
            rev: 1,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
            payload: { kind: 'note', doc: { type: 'doc', content } },
          })
        }
      }
      await new Promise((resolve) => (tx.oncomplete = resolve))
      db.close()
    }, plan.notes)
  const session = m4 ? await prepareColdOpen(page) : null
  const start = performance.now()
  await page.reload()
  await page.waitForSelector('[data-card]')
  const reload = performance.now() - start
  if (media) {
    await page.waitForSelector('article img')
    await page.waitForFunction(() => !window.previewStats().running)
  }
  const ready = performance.now() - start
  await page.evaluate(async () => {
    window.counts = () => {
      const all = [...document.querySelectorAll('[data-card]')]
      const visible = (el) => {
        const b = el.getBoundingClientRect()
        return b.x < innerWidth && b.y < innerHeight && b.bottom > 0 && b.right > 0
      }
      const paths = [...document.querySelectorAll('.react-flow__edge-path')]
      return {
        camera: document.querySelector('.react-flow__viewport').style.transform,
        overview: document.querySelectorAll('.overview .row').length,
        endpoints: document.querySelectorAll('.endpoint').length,
        visibleImages: [...document.images].filter(visible).length,
        previews: window.previewStats(),
        mounted: all.length,
        visible: all.filter(visible).length,
        edges: paths.length,
        intersectingPathBounds: paths.filter(visible).length,
        editors: document.querySelectorAll('.tiptap').length,
        images: document.images.length,
      }
    }
    window.samples = {
      long: [],
      motion: {},
      frames: {},
      type: [],
      create: [],
      counts: { start: counts() },
      memory: [],
    }
    window.memory = () => samples.memory.push(performance.memory?.usedJSHeapSize ?? null)
    memory()
    new PerformanceObserver((entries) =>
      samples.long.push(...entries.getEntries().map((e) => e.duration)),
    ).observe({ type: 'longtask' })
    window.painted = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
      )
    await painted()
    document.addEventListener(
      'dblclick',
      () => {
        window.started = performance.now()
      },
      { capture: true },
    )
    document.addEventListener(
      'beforeinput',
      () => {
        window.started = performance.now()
      },
      { capture: true },
    )
  })
  const interactions = m4 ? await traffic(page, plan, warm, errors) : null
  async function gesture(name, fn) {
    await page.evaluate((name) => {
      let last = 0
      samples.frames[name] = []
      const target =
        name === 'drag' ? window.dragTarget : document.querySelector('.react-flow__viewport')
      const motion = (samples.motion[name] = [])
      function tick(t) {
        const transform = target.style.transform
        if (motion.at(-1) !== transform) motion.push(transform)
        if (last) samples.frames[name].push(t - last)
        last = t
        window.raf = requestAnimationFrame(tick)
      }
      window.raf = requestAnimationFrame(tick)
    }, name)
    await fn()
    await page.evaluate(() => painted())
    await page.evaluate((name) => {
      cancelAnimationFrame(raf)
      if (name === 'drag') delete window.dragTarget
      samples.counts[name] = counts()
      memory()
    }, name)
  }
  const length = warm ? 350 : duration
  async function drag(x, y, positioned = false) {
    if (!positioned) await page.mouse.move(x, y)
    await page.mouse.down()
    const t = performance.now()
    do {
      const f = ((performance.now() - t) / length) * Math.PI * 2
      await page.mouse.move(x - 90 + 90 * Math.cos(f), y + 60 * (1 - Math.cos(f)))
      await page.waitForTimeout(10)
    } while (performance.now() - t < length)
    await page.mouse.move(x, y)
    await page.mouse.up()
  }
  // Start in the top gutter even when overlapping notes cover the rest of the scene.
  if (
    !(await page.evaluate(() =>
      document.elementFromPoint(1350, 5)?.classList.contains('react-flow__pane'),
    ))
  )
    throw Error('Pan target obscured')
  const finishExport = m6 ? await startExport(page) : null
  await gesture('pan', () => drag(1350, 5, m6))
  if (finishExport) await finishExport(plan.images.length, errors)
  await page.mouse.move(680, 450)
  await gesture('zoom', async () => {
    for (const [sign, count] of [
      [-1, 3],
      [1, 25],
      [-1, 25],
      [1, 3],
    ])
      for (let j = 0; j < count; j++) await page.mouse.wheel(0, sign * 100)
  })
  await page.waitForTimeout(200)
  // Reset around center before the drag. The zoom sweep may settle one frame late.
  await page.keyboard.press('Shift+0')
  await page.waitForTimeout(180)
  // Move the high-degree card clear of the collapsed sidebar and the auto-pan border.
  async function offset(dx, dy) {
    await page.mouse.move(690, 5)
    await page.mouse.down()
    await page.mouse.move(690 + dx, 5 + dy, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(150)
  }
  if (media) await offset(300, 160)
  const anchor = await page.evaluate(
    (id) => {
      const card = document.querySelector(`[data-card="${id}"]`)
      if (card) {
        const box = card.getBoundingClientRect()
        const x = box.left + 16,
          y = box.top + 16
        if (document.elementFromPoint(x, y)?.closest('[data-card]') === card) {
          window.dragTarget = card.closest('.react-flow__node')
          return [x, y]
        }
      }
      for (let y = 250; y <= 680; y += 40)
        for (let x = 560; x <= 1100; x += 40) {
          const card = document.elementFromPoint(x, y)?.closest('[data-card]')
          if (card) {
            window.dragTarget = card.closest('.react-flow__node')
            return [x, y]
          }
        }
    },
    media ? plan.notes[0].id : '',
  )
  dataset.dragId = await page.evaluate(() => window.dragTarget?.dataset.id)
  if (!anchor) throw Error('Drag target missing')
  if (m4) {
    dataset.dragDegree = 0
    for (const { source, target } of plan.edges)
      if (source === dataset.dragId || target === dataset.dragId) dataset.dragDegree++
    if (dataset.dragId !== plan.notes[0].id || dataset.dragDegree < 20)
      errors.push(`Missed high-degree drag target: ${dataset.dragId} (${dataset.dragDegree} edges)`)
  }
  await gesture('drag', () => drag(...anchor))
  await page.mouse.click(1430, 5)
  await page.waitForTimeout(100)
  if (media) {
    await page.mouse.move(990, 165)
    await page.mouse.down()
    await page.mouse.move(690, 5, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(150)
  }
  // At normal zoom a dense scene can cover the viewport. Pan to its right edge.
  if (layout === 'dense') {
    await page.mouse.move(1430, 5)
    await page.mouse.down()
    await page.mouse.move(900, 5, { steps: 12 })
    await page.mouse.up()
  }
  await page.waitForTimeout(150)
  await page.evaluate(() => {
    samples.counts.beforeCreate = counts()
  })
  const blank = await page.evaluate(() => {
    for (let y = 200; y < 720; y += 30)
      for (let x = 1050; x > 350; x -= 20)
        if (document.elementFromPoint(x, y)?.classList.contains('react-flow__pane')) return [x, y]
  })
  if (!blank) throw Error('No empty location')
  for (let i = 0; i < (warm ? 1 : 20); i++) {
    await page.mouse.dblclick(...blank)
    await page.waitForFunction(() => document.activeElement?.classList.contains('tiptap'), null, {
      timeout: 3000,
    })
    await page.evaluate(async () => samples.create.push((await painted()) - started))
    if (i === 0) {
      for (let j = 0; j < (warm ? 3 : 50); j++) {
        await page.keyboard.press('a')
        await page.evaluate(async () => samples.type.push((await painted()) - started))
      }
      if ((await page.locator('.tiptap').innerText()).length !== (warm ? 3 : 50))
        errors.push('typing mismatch')
      await page.evaluate(() => {
        samples.counts.type = counts()
      })
    }
    await page.keyboard.press('Escape')
    if (i === 0) await page.keyboard.press('Control+z')
    await page.waitForFunction(() => !document.querySelector('.tiptap'))
  }
  await page.waitForTimeout(250)
  await page.keyboard.press('Shift+1')
  await page.waitForTimeout(180)
  if (media) await page.waitForFunction(() => !window.previewStats().running)
  await page.evaluate(() => {
    samples.counts.fit = counts()
    memory()
  })
  if (media && !warm && layout === 'dense')
    await page.screenshot({
      path: `${dir}/${m4 ? `v${meta.sequence}-` : ''}${size}-${layout}-${cull}-fit.png`,
    })
  const visits = m4 ? await recovery(page, session, plan, warm) : null
  const samples = await page.evaluate(() => {
    memory()
    return samples
  })
  const summary = {}
  for (const [name, frames] of Object.entries(samples.frames)) {
    if (samples.motion[name].length < 2) errors.push(`${name} did not move`)
    if (!frames.length) errors.push(`${name} has no frame samples`)
    summary[name] = {
      fps: (1000 * frames.length) / frames.reduce((a, b) => a + b, 0),
      p50: percentile(frames, 0.5),
      p95: percentile(frames, 0.95),
      slow: frames.filter((n) => n > 33.3).length / frames.length,
    }
  }
  const latency = (values) => ({ p50: percentile(values, 0.5), p95: percentile(values, 0.95) })
  for (const name of ['type', 'create']) summary[name] = latency(samples[name])
  if (m4) {
    Object.assign(samples, interactions)
    samples.cold = await page.evaluate(() => window.cold)
    samples.recovery = visits
    if (!samples.search.some((s) => s.error))
      summary.search = latency(samples.search.map((s) => s.ms))
    summary.capture = latency(samples.capture)
    const last = visits.at(-1)
    summary.recovery = {
      peakHeap: Math.max(...visits.map((s) => s.heap)),
      peakPreviewBytes: Math.max(...visits.map((s) => s.previews.estimatedCacheBytes)),
      peakUrls: Math.max(...visits.map((s) => s.previews.activeObjectUrls)),
      settledHeap: last.retainedHeap,
      settledPreviewBytes: last.previews.estimatedCacheBytes,
      settledUrls: last.previews.activeObjectUrls,
    }
  }
  await page.close()
  return { summary, samples, errors, reload, ready, dataset }
}
try {
  for (const size of sizes)
    for (const layout of layouts) {
      const results = []
      for (let i = 0; i <= runs; i++) {
        const data = await run(size, layout, i === 0)
        console.log(size, layout, i, JSON.stringify(data.summary), data.errors)
        if ((m4 || i > 0) && data.errors.length) process.exitCode = 1
        if (i > 0) {
          results.push(data)
          writeFileSync(
            `${dir}/v${meta.sequence}-${media ? 'media' : 'text'}-${size}-${layout}-${cull}.json`,
            JSON.stringify({ meta: { ...meta, size, layout }, results }),
          )
        }
      }
    }
} finally {
  await browser.close()
  await server.close()
}
