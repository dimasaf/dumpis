import { test, expect, type Page } from '@playwright/test'
import { legacy } from './legacy'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('section.welcome')).toBeVisible()
})
async function write(page: Page, x: number, text: string) {
  await page.mouse.dblclick(x, 300)
  await expect(page.locator('.tiptap')).toBeFocused()
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
}
async function upload(page: Page) {
  const buffer = await page.screenshot({ clip: { x: 10, y: 20, width: 600, height: 300 } })
  await page
    .locator('.tools input')
    .setInputFiles({ name: 'dial.png', mimeType: 'image/png', buffer })
  await expect(page.locator('article.image img')).toBeVisible()
}
async function saved(page: Page) {
  await expect(page.getByText('Saving…')).toHaveCount(0)
  await expect(page.getByText('Save failed.')).toHaveCount(0)
}
async function ids(page: Page) {
  return page.evaluate(async () => {
    const req = indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely')
    const { promise, resolve, reject } = Promise.withResolvers<IDBValidKey[]>()
    req.onsuccess = () => {
      const assets = req.result.transaction('assets').objectStore('assets').getAllKeys()
      assets.onsuccess = () => resolve(assets.result)
      assets.onerror = () => reject(assets.error)
      req.result.close()
    }
    return promise
  })
}

test('move a captioned image into an existing note and back, undo, redo and reopen without copying', async ({
  page: p,
}) => {
  await write(p, 310, 'A radio')
  await upload(p)
  await p.getByTitle('Edit caption').click()
  await p.locator('article textarea').fill('One dial')
  await p.keyboard.press('Escape')
  await saved(p)
  const original = await ids(p)
  expect(original).toHaveLength(1)
  await p.getByTitle('Move into note…').click()
  await p.getByRole('dialog').getByText('A radio').click()
  const inline = p.locator('article.note img')
  await expect(inline).toBeVisible()
  await expect(p.locator('article')).toHaveCount(1)
  await expect(p.locator('figcaption')).toHaveText('One dial')
  await p.keyboard.press('ControlOrMeta+z')
  await expect(p.locator('article.image img')).toBeVisible()
  await p.keyboard.press('ControlOrMeta+Shift+z')
  await expect(inline).toBeVisible()
  await saved(p)
  await p.reload()
  await expect(inline).toBeVisible()
  await inline.click()
  await p.getByTitle('Manage images').click()
  await p.getByLabel('Image width').press('Home')
  await p.getByLabel('Image caption').fill('A knob')
  await p.getByText('Save', { exact: true }).click()
  await expect(inline).toHaveCSS('width', '64px')
  await expect(inline).toHaveCSS('height', '32px')
  await expect(inline).toHaveAttribute('alt', 'A knob')
  await p.getByTitle('Manage images').click()
  await p.getByText('Move to canvas').click()
  await expect(p.locator('article.image')).toHaveText('A knob')
  await expect(p.locator('article.note')).toHaveText('A radio')
  await p.keyboard.press('ControlOrMeta+z')
  await expect(inline).toBeVisible()
  await p.keyboard.press('ControlOrMeta+Shift+z')
  await saved(p)
  await p.reload()
  await expect(p.locator('article.image img')).toBeVisible()
  expect(await ids(p)).toEqual(original)
})

test('an unsent image reopens as a draft; saving to Unplaced protects it through placement', async ({
  page: p,
}) => {
  const buffer = await p.screenshot({ clip: { x: 10, y: 20, width: 600, height: 300 } })
  for (const save of [false, true]) {
    await p.goto('/capture')
    if (!save)
      await p
        .locator('dialog input[type=file]')
        .setInputFiles({ name: 'dial.png', mimeType: 'image/png', buffer })
    await expect(p.getByTitle('Remove image')).toBeVisible()
    if (save) await p.locator('dialog .save').click()
    else await p.keyboard.press('Escape')
    await expect(p.locator('dialog')).toHaveCount(0)
    await saved(p)
    expect(await ids(p)).toHaveLength(save ? 1 : 0)
  }
  await p.reload()
  await p.locator('aside').getByText('Unplaced').click()
  await p.getByText('Place', { exact: true }).click()
  await expect(p.locator('article.image img')).toBeVisible()
  await saved(p)
  await p.reload()
  await expect(p.locator('article.image img')).toBeVisible()
  expect(await ids(p)).toHaveLength(1)
})
test('another tab cannot reclaim a deleted image still held by undo', async ({
  page: p,
  context,
}) => {
  await legacy(p)
  await upload(p)
  await p.keyboard.press('Delete')
  await expect(p.locator('article')).toHaveCount(0)
  await saved(p)
  const peer = await context.newPage()
  await peer.goto('/')
  await expect(peer.locator('section.welcome')).toBeVisible()
  expect(await ids(peer)).toHaveLength(1)
  await peer.close()
  await p.keyboard.press('ControlOrMeta+z')
  await expect(p.locator('article.image img')).toBeVisible()
  await saved(p)
  await p.reload()
  await expect(p.locator('article.image img')).toBeVisible()
})

test('paste creates an isolated web link without fetching it, never a script URL', async ({
  page: p,
}) => {
  const external: string[] = []
  p.on('request', (r) => {
    if (r.url().includes('example.invalid')) external.push(r.url())
  })
  await p.mouse.move(400, 280)
  for (const text of ['javascript:alert(1)', 'https://example.invalid/reference'])
    await p.evaluate((text) => {
      const data = new DataTransfer()
      data.setData('text/plain', text)
      document.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      )
    }, text)
  await expect(p.locator('article')).toHaveCount(1)
  await saved(p)
  await p.reload()
  const link = p.locator('article a')
  await expect(link).toHaveAttribute('href', 'https://example.invalid/reference')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(external).toEqual([])
})

test('cancel a blank branch and edit the direction and label between existing cards', async ({
  page: p,
}) => {
  await write(p, 400, 'First')
  const connect = async () => {
    await p.locator('article').filter({ hasText: 'First' }).getByLabel('Connect right').hover()
    await p.mouse.down()
    await p.mouse.move(920, 329, { steps: 14 })
    await p.mouse.up()
  }
  await connect()
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(p.locator('article')).toHaveCount(1)
  const edge = p.locator('.react-flow__edge-path')
  await expect(edge).toHaveCount(0)
  await write(p, 880, 'Second')
  await connect()
  await expect(p.locator('.edge-arrow-end')).toBeVisible()
  await expect(p.locator('.edge-arrow-start')).toHaveCount(0)
  const editLine = async () => {
    const [x, y] = await edge.evaluate((el: SVGPathElement) => {
      const point = el.getPointAtLength(el.getTotalLength() / 3).matrixTransform(el.getScreenCTM()!)
      return [point.x, point.y]
    })
    await p.mouse.click(x, y)
  }
  await editLine()
  await p.getByLabel('Connection label').fill('feeds')
  await p.getByLabel('Direction').selectOption('both')
  await p.getByText('Save', { exact: true }).click()
  const startArrow = p.locator('.edge-arrow-start')
  const endArrow = p.locator('.edge-arrow-end')
  await expect(startArrow).toBeVisible()
  const originalArrowWidth = (await endArrow.boundingBox())!.width
  const second = p.locator('article').filter({ hasText: 'Second' })
  const bounds = (await second.boundingBox())!
  await p.keyboard.down('Alt')
  await p.mouse.move(bounds.x + 40, bounds.y + 24)
  await p.mouse.down()
  await p.mouse.move(bounds.x + 40 - 216, bounds.y + 24, { steps: 12 })
  await p.mouse.up()
  await p.keyboard.up('Alt')
  await expect
    .poll(async () => (await endArrow.boundingBox())?.width)
    .toBeLessThan(originalArrowWidth)
  const widths = [(await startArrow.boundingBox())!.width, (await endArrow.boundingBox())!.width]
  expect(widths[0]).toBeCloseTo(widths[1], 3)
  await p.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await second.boundingBox())?.x).toBe(bounds.x)
  await saved(p)
  await p.reload()
  await expect(p.locator('.react-flow__edge text')).toHaveText('feeds')
  await expect(p.locator('.edge-arrow-start')).toBeVisible()
  await editLine()
  await p.getByLabel('Direction').selectOption('none')
  await p.getByText('Save', { exact: true }).click()
  await expect(p.locator('.edge-arrow')).toHaveCount(0)
  await editLine()
  await p.getByText('Delete connection').click()
  await expect(edge).toHaveCount(0)
  await p.keyboard.press('ControlOrMeta+z')
  await expect(edge).toHaveCount(1)
})

test('a curve crossing the viewport remains editable with neither card mounted', async ({
  page: p,
}) => {
  await write(p, 400, 'Start')
  await p.locator('article').getByLabel('Connect right').hover()
  await p.mouse.down()
  await p.mouse.move(880, 329, { steps: 12 })
  await p.mouse.up()
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.type('End')
  await p.keyboard.press('Escape')
  await saved(p)
  // Place both endpoints well outside overscan in this isolated workspace.
  await p.evaluate(async () => {
    const req = indexedDB.open(sessionStorage.getItem('loosely-guest') || 'loosely')
    const { promise, resolve, reject } = Promise.withResolvers<void>()
    req.onsuccess = () => {
      const tx = req.result.transaction('nodes', 'readwrite')
      const cursor = tx.objectStore('nodes').openCursor()
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) return
        row.update({ ...row.value, x: row.value.x < 600 ? -1200 : 2400 })
        row.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      req.result.close()
    }
    return promise
  })
  await p.reload()
  const path = p.locator('.react-flow__edge-path')
  await expect(path).toHaveCount(1)
  await expect(p.locator('article')).toHaveCount(0)
  const box = await path.boundingBox()
  await p.mouse.click(720, box!.y + box!.height / 2)
  await expect(p.getByLabel('Connection label')).toBeVisible()
})
test('resizing while editing retains caret and a single editor', async ({ page: p }) => {
  await p.mouse.dblclick(450, 300)
  const editor = p.locator('.tiptap')
  await expect(editor).toBeFocused()
  await p.keyboard.type('ac')
  await p.keyboard.press('ArrowLeft')
  await p.getByLabel('Resize width').hover()
  await p.mouse.down()
  await p.mouse.move(800, 360, { steps: 8 })
  await p.mouse.up()
  await expect(editor).toBeFocused()
  await p.keyboard.type('b')
  await expect(editor).toHaveText('abc')
  await p.keyboard.press('Escape')
  await saved(p)
  await p.reload()
  await expect(p.locator('article')).toHaveText('abc')
  expect((await p.locator('article').boundingBox())!.width).toBeGreaterThan(300)
})
