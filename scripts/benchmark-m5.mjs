import { chromium } from '@playwright/test'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { counts, fixture } from '../src/testing/fixtures.ts'
import { seedMedia } from './seed-media.mjs'

const sizes = process.env.SIZES?.split(',') ?? Object.keys(counts)
const layouts = (process.env.LAYOUTS ?? 'spread,dense').split(',')
const dir = process.env.RESULTS || 'docs/performance/runs'
for (const size of sizes) assert(Object.hasOwn(counts, size), `Unknown size: ${size}`)
for (const layout of layouts)
  assert(['spread', 'dense'].includes(layout), `Unknown layout: ${layout}`)
const viewport = { width: 1440, height: 900 }
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const meta = {
  build: hash('dist/index.html'),
  lock: hash('bun.lock'),
  cpu: os.cpus()[0].model,
  ram: os.totalmem(),
  os: `${os.platform()} ${os.release()} ${os.arch()}`,
  viewport,
  timing:
    'Navigation-relative ms. Worker post to reply or termination includes startup and transfer, not CPU. Frame and paint timings are rAF proxies.',
}

function instrument() {
  // Observe the real request and reply, including a terminate() before the first reply.
  const post = Worker.prototype.postMessage
  Worker.prototype.postMessage = function (data, ...args) {
    if (data?.kind !== 'Flow') return post.call(this, data, ...args)
    const job = (window.layoutJob = {
      id: data.job,
      boxes: data.boxes,
      links: data.links.length,
      posted: performance.now(),
    })
    this.addEventListener(
      'message',
      ({ data }) => {
        if (data.job !== job.id) return
        job.reply = performance.now()
        job.positions = data.positions
      },
      { capture: true },
    )
    this.addEventListener('error', (e) => (job.error = e.message || 'Worker error'))
    const terminate = this.terminate
    this.terminate = function () {
      job.terminated ??= performance.now()
      terminate.call(this)
    }
    post.call(this, data, ...args)
    job.postMs = performance.now() - job.posted
  }
  const gesture = (window.gesture = { frames: [] })
  function start() {
    gesture.start = performance.now()
    function tick() {
      const now = performance.now()
      if (gesture.last) gesture.frames.push(now - gesture.last)
      gesture.last = now
      if (!gesture.end) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  function end() {
    gesture.end = performance.now()
  }
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (window.layoutJob) {
        gesture.target = e.target.closest('.react-flow__nodesselection-rect')
          ? 'selection'
          : e.target.closest('[data-card]')?.dataset.card
        start()
      }
    },
    true,
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (gesture.start && e.buttons === 1) gesture.firstMove ??= performance.now()
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    () => {
      if (gesture.start) end()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'z' && window.layoutJob && !e.ctrlKey) start()
    },
    true,
  )
  window.addEventListener(
    'keyup',
    (e) => {
      if (e.key === 'z' && gesture.start) end()
    },
    true,
  )
  window.painted = () =>
    new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
    )
}

async function changedNodes(page) {
  await page.getByText('Saving…', { exact: true }).waitFor({ state: 'hidden' })
  return page.evaluate(async () => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await read(indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely'))
    try {
      const nodes = await read(db.transaction('nodes').objectStore('nodes').getAll())
      return nodes.filter((n) => n.rev !== 1).map(({ id, rev, x, y }) => ({ id, rev, x, y }))
    } finally {
      db.close()
    }
  })
}

async function sample(page, plan, drag) {
  await page.reload()
  await page.waitForSelector('article img')
  await page.waitForFunction(() => !window.previewStats().running)
  if (!(await page.locator('.minimap').count())) await page.keyboard.press('m')
  await page.locator('.minimap').waitFor()
  if (drag) {
    // Move the high-degree card out from under the controls before either run.
    await page.mouse.move(690, 5)
    await page.mouse.down()
    await page.mouse.move(990, 165, { steps: 4 })
    await page.mouse.up()
  }
  await page.evaluate(() => painted())
  // A shallow marquee intersects just the first two cards, even in overlapping rows.
  const notes = plan.notes.slice(0, 2)
  const anchor = page.locator(`[data-card="${notes[0].id}"]`)
  const first = await anchor.boundingBox()
  const second = await page.locator(`[data-card="${notes[1].id}"]`).boundingBox()
  await page.keyboard.down('Shift')
  await page.mouse.move(first.x - 24, first.y - 24)
  await page.mouse.down()
  await page.mouse.move(second.x + 16, second.y + 16, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await page.waitForFunction(
    () => document.querySelectorAll('.react-flow__node.selected').length === 2,
  )
  const scene = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-card]')]
    return {
      mounted: cards.length,
      visible: cards.filter((el) => {
        const b = el.getBoundingClientRect()
        return b.x < innerWidth && b.y < innerHeight && b.right > 0 && b.bottom > 0
      }).length,
      paths: document.querySelectorAll('.react-flow__edge-path').length,
      images: document.images.length,
      editors: document.querySelectorAll('.tiptap').length,
    }
  })
  await page.keyboard.press('Control+Shift+t')
  await page.getByRole('button', { name: 'Flow', exact: true }).click()
  let entered
  if (drag) {
    const box = await anchor.boundingBox()
    const x = box.x + 16,
      y = box.y + 16
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 120, y + 80, { steps: 12 })
    await page.mouse.up()
  } else {
    // Leave the pointer where the dialog closed throughout the hold and release.
    await page.keyboard.down('z')
    const overlay = page.locator('.temporary-overview svg path').first()
    await overlay.waitFor({ state: 'attached' })
    entered = await page.evaluate(() => painted())
    await page.keyboard.up('z')
    await overlay.waitFor({ state: 'detached' })
  }
  const paintedAt = await page.evaluate(() => painted())
  // Only two visible cards go to ELK, even on Extreme. Let the overview job finish.
  await page.getByRole('button', { name: 'Cancel layout' }).waitFor({ state: 'hidden' })
  const { job, gesture } = await page.evaluate(() => ({ job: window.layoutJob, gesture }))
  assert(job?.terminated, 'No real layout job observed')
  assert.equal(job.error, undefined)
  assert.equal(job.boxes.length, notes.length)
  assert(gesture.start && gesture.end, 'Gesture was not recorded')
  if (job.reply) assert.equal(job.positions?.length, notes.length, 'Flow failed')
  const finish = job.reply ?? job.terminated
  const overlapMs = Math.max(0, Math.min(gesture.end, finish) - Math.max(gesture.start, job.posted))
  const frames = gesture.frames.toSorted((a, b) => a - b)
  const summary = {
    overlapMs,
    completedBeforeInput: !!job.reply && job.reply <= gesture.start,
    workerMs: finish - job.posted,
    outcome: job.reply ? 'replied' : 'terminated',
    fps: frames.length ? (1000 * frames.length) / frames.reduce((sum, ms) => sum + ms, 0) : null,
    p95FrameMs: frames[Math.ceil(frames.length * 0.95) - 1] ?? null,
    slowShare: frames.length ? frames.filter((ms) => ms > 33.3).length / frames.length : null,
    ...(drag ? { dragMs: gesture.end - gesture.start } : { enterMs: entered - gesture.start }),
    releaseMs: paintedAt - gesture.end,
  }
  if (drag) {
    assert(
      [notes[0].id, 'selection'].includes(gesture.target),
      `Unexpected target: ${gesture.target}`,
    )
    assert(gesture.firstMove, 'No drag movement recorded')
    // A reply racing cancellation is harmless only if it did not write the graph.
    summary.completedBeforeMove = !!job.reply && job.reply < gesture.firstMove
    const changed = await changedNodes(page)
    assert.equal(changed.length, notes.length, 'Unexpected writes during drag')
    for (const note of notes) {
      const i = job.boxes.findIndex((b) => b.x === note.x && b.y === note.y)
      assert(i >= 0, 'Layout included an unexpected card')
      const from = summary.completedBeforeMove ? job.positions[i] : note
      const row = changed.find((n) => n.id === note.id)
      assert.equal(row?.rev, from.x === note.x && from.y === note.y ? 2 : 3)
      assert(
        Math.abs(row.x - from.x - 120) <= 7 && Math.abs(row.y - from.y - 80) <= 7,
        'Drag was lost or overwritten by layout',
      )
    }
    await page.keyboard.press('Control+z')
    if (summary.completedBeforeMove) await page.keyboard.press('Control+z')
    for (const { id, x, y } of await changedNodes(page)) {
      const original = notes.find((n) => n.id === id)
      assert(original?.x === x && original.y === y, 'Undo did not restore the fixture')
    }
  } else assert(job.reply, 'Overview cancelled the layout')
  return { scene, summary, gesture, job }
}

mkdirSync(dir, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 4186, strictPort: true } })
let browser
try {
  browser = await chromium.launch({
    executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
  })
  meta.browser = browser.version()
  for (const size of sizes)
    for (const layout of layouts) {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      const plan = fixture(size, layout === 'dense')
      const result = {
        meta: { ...meta, size, layout, seed: plan.seed, version: plan.version },
        errors,
      }
      try {
        await page.goto('http://127.0.0.1:4186/')
        await page.waitForSelector('.welcome h1')
        result.dataset = await seedMedia(page, plan)
        await page.addInitScript(instrument)
        for (const name of ['drag', 'overview']) {
          try {
            result[name] = await sample(page, plan, name === 'drag')
          } catch (error) {
            errors.push(`${name}: ${error.stack}`)
          }
        }
      } catch (error) {
        errors.push(String(error.stack))
      } finally {
        await page.close()
      }
      writeFileSync(`${dir}/m5-${size}-${layout}.json`, JSON.stringify(result))
      console.log(size, layout, result.drag?.summary, result.overview?.summary, errors)
      if (errors.length) process.exitCode = 1
    }
} finally {
  await browser?.close()
  await server.close()
}
