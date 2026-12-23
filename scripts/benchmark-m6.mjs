import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

export async function startExport(page) {
  await page.keyboard.press('m')
  await page.locator('.minimap').waitFor()
  await page.keyboard.press('Control+k')
  const query = page.getByLabel('Search thoughts')
  await query.fill('Backup and restore')
  await page.locator('.results .nav').filter({ hasText: 'Backup and restore' }).click()
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage
    const timing = (window.samples.export = {})
    Worker.prototype.postMessage = function (input, ...args) {
      if (input?.format !== 'markdown') return post.call(this, input, ...args)
      Worker.prototype.postMessage = post
      timing.posted = performance.now()
      this.addEventListener(
        'message',
        () => {
          timing.reply = performance.now()
        },
        { once: true },
      )
      post.call(this, input, ...args)
      timing.postMs = performance.now() - timing.posted
    }
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (!e.target.closest('.react-flow__pane')) return
        timing.panStart = performance.now()
        window.addEventListener(
          'pointerup',
          () => {
            timing.panEnd = performance.now()
          },
          { once: true, capture: true },
        )
      },
      { capture: true, signal: (window.exportEvents = new AbortController()).signal },
    )
  })
  // Position before activation so a short export can overlap the first real pan input.
  await page.getByRole('button', { name: 'Export Markdown' }).focus()
  await page.mouse.move(1350, 5)
  const file = page.waitForEvent('download').catch(() => null)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('dialog.backup'), null, {
    polling: 1,
    timeout: 10000,
  })
  return async (expected, errors) => {
    const download = await file
    const measured = await page.evaluate(() => {
      window.exportEvents.abort()
      const t = window.samples.export
      t.workerMs = t.reply - t.posted
      t.overlapMs = Math.max(0, Math.min(t.reply, t.panEnd) - Math.max(t.posted, t.panStart))
      return Number.isFinite(t.overlapMs)
    })
    if (!measured) errors.push('Missing worker or pan timing')
    if (!download) {
      errors.push('Markdown download failed')
      return
    }
    const bytes = await readFile(await download.path())
    let attachments = 0
    const files = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (name.startsWith('attachments/') && originalSize) attachments++
        return name === 'README.md'
      },
    })
    if (!files['README.md']?.length || attachments !== expected)
      errors.push(`Unexpected Markdown archive: ${attachments} images, expected ${expected}`)
    await page.evaluate((details) => Object.assign(window.samples.export, details), {
      bytes: bytes.length,
      attachments,
    })
    await download.delete()
  }
}
