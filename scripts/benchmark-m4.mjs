import { instrument, queries, search } from './search-samples.mjs'

export async function prepareColdOpen(page) {
  const session = await page.context().newCDPSession(page)
  await session.send('Network.setCacheDisabled', { cacheDisabled: true })
  await session.send('Network.setBypassServiceWorker', { bypass: true })
  await page.addInitScript(() => {
    const cold = (window.cold = { dpr: devicePixelRatio, indexMs: null, firstDecodeMs: null })
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-card]')) return
      cold.firstCardAt = performance.now()
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true })

    // resetSearch posts its initial tables synchronously. A read-only FIFO barrier measures
    // submission through reply, including startup and transfer, not isolated worker CPU time.
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...args) {
      if (Array.isArray(message?.changes)) {
        Worker.prototype.postMessage = post
        cold.indexStart = performance.now()
        this.addEventListener(
          'message',
          ({ data }) => {
            if (data.job === -1) cold.indexMs = performance.now() - cold.indexStart
          },
          { once: true },
        )
        queueMicrotask(() => this.postMessage({ query: '', job: -1 }))
      }
      return post.call(this, message, ...args)
    }

    const decode = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = function () {
      if (!this.src.startsWith('blob:')) return decode.call(this)
      HTMLImageElement.prototype.decode = decode
      cold.firstDecodeStart = performance.now()
      return decode.call(this).then(() => {
        cold.firstDecodeMs = performance.now() - cold.firstDecodeStart
      })
    }
  })
  return session
}

async function capture(page, count) {
  const field = page.getByPlaceholder('Drop a thought…', { exact: true })
  const expected = []
  const times = []
  for (let i = 1; i <= count; i++) {
    const text = `Inbox thought ${i}`
    expected.push(text)
    await page.keyboard.press('Control+Shift+Space')
    await field.fill(text)
    await field.evaluate((el) => {
      el.addEventListener(
        'keydown',
        () => {
          window.captureStart = performance.now()
        },
        { once: true },
      )
    })
    await field.press('Enter')
    await field.waitFor({ state: 'detached', timeout: 5000 })
    times.push(await page.evaluate(async () => (await painted()) - window.captureStart))
  }
  const saved = await page.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await read(indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely'))
    try {
      const rows = await read(db.transaction('inbox').objectStore('inbox').getAll())
      return rows.map(({ payload }) => payload.doc.content[0].content[0].text)
    } finally {
      db.close()
    }
  })
  if (saved.length !== count || !expected.every((text) => saved.includes(text)))
    throw Error(`Unexpected persisted captures: ${JSON.stringify(saved)}`)
  return times
}

export async function traffic(page, plan, warm, errors) {
  const samples = { capture: await capture(page, warm ? 1 : 3), search: [] }
  await page.keyboard.press('Control+k')
  const input = page.getByLabel('Search thoughts', { exact: true })
  await input.evaluate(instrument)
  samples.prime = await search(input, ['prime', 'Group 1'])
  if (samples.prime.error) throw Error(samples.prime.error)
  for (const test of queries(plan)) {
    const sample = await search(input, test)
    samples.search.push(sample)
    if (sample.error) errors.push(`${sample.query}: ${sample.error}`)
  }
  await page.locator('dialog header button').click()
  await input.waitFor({ state: 'detached' })
  return samples
}

export async function recovery(page, session, plan, warm) {
  const input = page.getByLabel('Search thoughts', { exact: true })
  const visits = []
  async function visit(pass, area, { caption }) {
    await page.keyboard.press('Control+k')
    await input.fill(caption)
    // Reference 0 is inline; standalone captions need an exact match (1 vs 11, etc.).
    if (area === 0) await input.press('Enter')
    else await page.locator('.results').getByText(caption, { exact: true }).click()
    await page.waitForFunction((caption) => {
      const img = document.querySelector(`article:has(.resize) img[alt="${caption}"]`)
      if (!img?.naturalWidth) return false
      const b = img.getBoundingClientRect()
      return b.x < innerWidth && b.y < innerHeight && b.bottom > 0 && b.right > 0
    }, caption)
    await page.evaluate(() => painted())
    await page.waitForFunction(() => {
      const { running, queued } = window.previewStats()
      return !running && !queued
    })
    const sample = await page.evaluate(() => ({
      heap: performance.memory.usedJSHeapSize,
      ...counts(),
    }))
    if (area === 0) {
      // Compare retained heap at the same view after camera persistence, outside gesture timing.
      await page.waitForTimeout(250)
      await session.send('HeapProfiler.collectGarbage')
      sample.retainedHeap = await page.evaluate(() => performance.memory.usedJSHeapSize)
    }
    visits.push({ pass, area, caption, ...sample })
  }
  const standalone = plan.images.filter((image) => !image.embedded)
  await visit(0, 0, plan.images[0])
  for (let pass = 1; pass <= (warm ? 1 : 3); pass++) {
    for (let i = 0; i < 10; i++)
      await visit(pass, i + 1, standalone[Math.round((i * (standalone.length - 1)) / 9)])
    await visit(pass, 0, plan.images[0])
  }
  return visits
}
