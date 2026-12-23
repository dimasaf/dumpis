import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'

async function open(p: Page) {
  await p.getByTitle('Backup and restore').click()
  await expect(p.locator('dialog.backup')).toBeVisible()
}
async function image(p: Page) {
  await p.goto('/')
  await expect(p.locator('html')).toHaveAttribute('data-offline', 'ready', { timeout: 10000 })
  const buffer = await p.screenshot({ clip: { x: 20, y: 20, width: 300, height: 200 } })
  await p
    .locator('.tools input')
    .setInputFiles({ name: 'study.png', mimeType: 'image/png', buffer })
  await expect(p.locator('article.image img')).toBeVisible()
  await expect(p.getByText('Saving…')).toHaveCount(0)
  return buffer
}
async function addText(p: Page) {
  await p.mouse.dblclick(370, 220)
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.type('Paper radio <script>alert(1)</script>')
  await p.keyboard.press('Escape')
  await expect(p.getByText('Saving…')).toHaveCount(0)
}

test('an older automatic snapshot keeps a deleted original and can be rolled back', async ({
  page: p,
}) => {
  const original = await image(p)
  await open(p)
  const copy = p.getByRole('button', { name: /Review snapshot/ })
  await expect(copy).toHaveCount(1)
  await p.keyboard.press('Escape')
  await p.keyboard.press('Control+a')
  await p.keyboard.press('Delete')
  await expect(p.locator('article.image')).toHaveCount(0)
  await addText(p)
  await p.reload()
  await open(p)
  await copy.click()
  await expect(p.getByText(/1 cards · 0 connections/)).toBeVisible()
  await expect(p.getByText(/1 images/)).toBeVisible()
  await expect(p.locator('article')).toContainText('Paper radio')
  const restore = p.getByRole('button', { name: 'Restore', exact: true })
  await restore.click()
  await expect(p.locator('article.image img')).toBeVisible()
  await expect(p.locator('article')).toHaveCount(1)
  await open(p)
  const download = p.waitForEvent('download')
  await p.getByText('Export ZIP').click()
  const files = unzipSync(await readFile(await (await download).path()))
  expect(Buffer.from(files[Object.keys(files).find((k) => k.startsWith('assets/'))!])).toEqual(
    original,
  )
  await p.getByText('Return to previous workspace').click()
  await restore.click()
  await expect(p.locator('article')).toContainText('Paper radio')
})

test('offline content exports keep original Markdown attachments, exclude drafts and render as standalone images', async ({
  page: p,
  context,
}, info) => {
  const original = await image(p)
  await addText(p)
  await p.keyboard.press('Control+Shift+Space')
  await p.getByLabel('Thought', { exact: true }).fill('Private unsent draft')
  await p.keyboard.press('Escape')
  await context.setOffline(true)
  await p.reload()
  await expect(p.locator('article.image img')).toBeVisible()
  async function file(name: string, ext: string) {
    await open(p)
    const downloading = p.waitForEvent('download', { timeout: 8000 })
    await p.getByRole('button', { name: 'Export ' + name, exact: true }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(new RegExp('\\.' + ext + '$'))
    const path = info.outputPath('study.' + ext)
    await download.saveAs(path)
    return readFile(path)
  }
  const json = await file('JSON', 'json')
  expect(json.toString()).not.toContain('Private unsent draft')
  const data = JSON.parse(json.toString())
  expect(Object.keys(data.graph.nodes)).toHaveLength(2)
  expect(data.assets).toHaveLength(1)
  expect(data.assets[0]).not.toHaveProperty('original')
  expect(data.assets[0]).not.toHaveProperty('sizes')
  const files = unzipSync(await file('Markdown', 'md.zip'))
  const attachment = Object.keys(files).find(
    (k) => k.startsWith('attachments/') && k.endsWith('.png'),
  )!
  expect(Buffer.from(files[attachment])).toEqual(original)
  const md = strFromU8(files['README.md'])
  expect(md).toContain(attachment)
  expect(md).toContain('Paper radio')
  expect(md).not.toContain('<script>')
  const svg = await file('SVG', 'svg')
  const text = svg.toString()
  expect(text).toContain('Paper radio')
  expect(text).not.toMatch(
    /<script|<foreignObject|href=["']https?:|Private unsent draft|Saved locally/i,
  )
  expect(text).toContain('data:image/')
  const png = await file('PNG', 'png')
  const viewer = await context.newPage()
  for (const [type, bytes] of [
    ['image/png', png],
    ['image/svg+xml', svg],
  ] as const) {
    const result = await viewer.evaluate(
      async (src) => {
        const img = new Image()
        img.src = src
        await img.decode()
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        const ctx = c.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const pixels = ctx.getImageData(0, 0, c.width, c.height).data
        return { width: c.width, colors: new Set(new Uint32Array(pixels.buffer)).size }
      },
      `data:${type};base64,${bytes.toString('base64')}`,
    )
    expect(result.width).toBeGreaterThan(320)
    expect(result.colors).toBeGreaterThan(20)
  }
})
