import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { legacy } from './legacy'

async function ready(p: Page) {
  await expect(p.locator('html')).toHaveAttribute('data-offline', 'ready', { timeout: 10000 })
  await expect(p.locator('.react-flow__pane')).toBeVisible()
}
async function saved(p: Page) {
  await expect(p.getByText('Saving…')).toHaveCount(0)
  await expect(p.getByText('Save failed.')).toHaveCount(0)
}
async function backup(p: Page) {
  await p.keyboard.press('Control+k')
  const search = p.getByLabel('Search thoughts')
  await search.fill('Backup and restore')
  await expect(p.locator('.results .nav')).toContainText('Backup and restore')
  await search.press('Enter')
  await expect(p.locator('dialog.backup')).toBeVisible()
  const download = p.waitForEvent('download')
  await p.getByText('Export ZIP').click()
  await expect(p.getByRole('alert')).toHaveCount(0)
  const file = await readFile(await (await download).path())
  await p.keyboard.press('Escape')
  return file
}

test('legacy notebook: link a photo, group, capture, reopen offline, search, restore a ZIP into an empty profile and roll back', async ({
  page: p,
  context,
  browser,
  baseURL,
}) => {
  test.setTimeout(50000)
  await p.goto('/')
  await ready(p)
  await legacy(p)
  await p.mouse.dblclick(385, 280)
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.type('What if it felt like an old radio?')
  await p.keyboard.press('Escape')
  const question = p.locator('article').filter({ hasText: 'old radio?' })
  const buffer = await p.screenshot({ clip: { x: 365, y: 255, width: 300, height: 155 } })
  await p.mouse.move(850, 555)
  await p.evaluate((bytes) => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array(bytes)], 'radio.png', { type: 'image/png' }))
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: dt })
    document.dispatchEvent(paste)
  }, Array.from(buffer))
  await expect(p.locator('article.image img')).toBeVisible()
  async function connect(y: number) {
    await question.hover()
    await question.getByLabel('Connect right').hover()
    await p.mouse.down()
    await p.mouse.move(890, y, { steps: 14 })
    await p.mouse.up()
  }
  await connect(240)
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.type('One dial for volume')
  await p.keyboard.press('Escape')
  await connect(600)
  await expect(p.locator('.react-flow__edge-path')).toHaveCount(2)
  await p.keyboard.press('Control+a')
  await p.keyboard.press('Control+g')
  await p.getByLabel('Group name').fill('Music Player')
  await p.getByLabel('Main idea').selectOption({ label: 'What if it felt like an old radio?' })
  await p.locator('dialog .save').click()
  await expect(question).toHaveCSS(
    'background-color',
    'color(srgb 0.223529 0.270588 0.32549 / 0.68)',
  )
  await expect(p.locator('article.image')).toHaveCSS(
    'background-color',
    'color(srgb 0.196078 0.196078 0.211765 / 0.68)',
  )
  await p.mouse.click(1220, 480)
  await p.locator('aside').getByTitle('Create group').click()
  await p.getByLabel('Group name').fill('Character Design')
  await p.locator('dialog .save').click()
  const music = p.locator('aside').getByText('Music Player')
  const viewport = p.locator('.react-flow__viewport')
  const transform = await viewport.evaluate((el) => getComputedStyle(el).transform)
  await music.dblclick()
  await expect(p.getByText('Exit focus')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(viewport).toHaveCSS('transform', transform)
  await p.keyboard.press('Control+Shift+Space')
  const input = p.getByLabel('Thought', { exact: true })
  await input.fill('Test a warmer glow #mus')
  await input.press('Enter')
  await expect(p.getByLabel('Destination').locator('option:checked')).toHaveText('#Music Player')
  await expect(input).toHaveValue('Test a warmer glow')
  await input.press('Enter')
  await expect(input).toHaveCount(0)
  await saved(p)
  await p.close()
  await context.setOffline(true)
  const offline = await context.newPage()
  await offline.goto('/')
  await ready(offline)
  await offline.keyboard.press('Control+k')
  await offline.getByLabel('Search thoughts').fill('warmer')
  await offline.keyboard.press('Enter')
  await expect(offline.locator('.selected article')).toHaveText('Test a warmer glow')
  const original = await backup(offline)
  const files = unzipSync(original)
  const originalData = JSON.parse(new TextDecoder().decode(files['workspace.json']))
  const path = Object.keys(files).find((k) => k.startsWith('assets/'))!
  expect(Buffer.from(files[path]).equals(buffer)).toBe(true)
  expect(Object.keys(originalData.graph.groups)).toHaveLength(2)
  expect(Object.keys(originalData.graph.edges)).toHaveLength(2)
  expect(Object.keys(originalData.graph.nodes)).toHaveLength(4)
  const fresh = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  })
  try {
    const dest = await fresh.newPage()
    await dest.goto('/')
    await ready(dest)
    await dest.getByTitle('Backup and restore').click()
    const picker = dest.locator('dialog input[type=file]')
    const bad = Buffer.from(original)
    bad[60] ^= 1
    await picker.setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: bad })
    await expect(dest.getByRole('alert')).toContainText('has not changed')
    await expect(dest.locator('section.welcome')).toBeVisible()
    await picker.setInputFiles({
      name: 'backup.zip',
      mimeType: 'application/zip',
      buffer: original,
    })
    await expect(dest.getByText(/4 cards · 2 connections · 2 groups/)).toBeVisible()
    await expect(dest.locator('section.welcome')).toBeVisible()
    await dest.getByRole('button', { name: 'Restore', exact: true }).click()
    await expect(dest.locator('aside').getByText('Character Design')).toBeVisible()
    const restored = unzipSync(await backup(dest))
    const restoredData = JSON.parse(new TextDecoder().decode(restored['workspace.json']))
    const normalize = (x: unknown) =>
      JSON.parse(JSON.stringify(x, (key, value) => (key === 'workspaceId' ? undefined : value)))
    expect(normalize(restoredData.graph)).toEqual(normalize(originalData.graph))
    expect(Buffer.from(restored[path]).equals(buffer)).toBe(true)
    await dest.keyboard.press('Shift+1')
    await expect(dest.locator('article.image img')).toBeVisible()
    await dest.getByTitle('Backup and restore').click()
    await dest.getByText('Return to previous workspace').click()
    await dest.getByRole('button', { name: 'Restore', exact: true }).click()
    await expect(dest.locator('section.welcome')).toBeVisible()
  } finally {
    await fresh.close()
  }
})

test('a disappearing target offers Unplaced, and a failed ledger write leaves the draft available for one retry', async ({
  page: p,
  context,
}) => {
  await p.goto('/')
  await ready(p)
  await legacy(p)
  await p.getByTitle('Create group').click()
  await p.getByLabel('Group name').fill('Dials')
  await p.locator('dialog .save').click()
  await saved(p)
  const tab = await context.newPage()
  await tab.goto('/capture')
  const field = tab.getByLabel('Thought', { exact: true })
  await field.fill('Test #Di')
  await field.press('Escape')
  await expect(field).toBeFocused()
  await field.fill('Test #Dial')
  await field.press('Enter')
  await expect(field).toHaveValue('Test')
  await saved(tab)
  await p.locator('aside').getByText('Dials').press('F2')
  await p.getByText('Dissolve group').click()
  await saved(p)
  await field.press('Enter')
  await tab.getByText('Use Unplaced').click()
  await expect(field).toHaveValue('Test')
  await tab.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args: Parameters<typeof add>) {
      if (this.name === 'captures') {
        IDBObjectStore.prototype.add = add
        throw new DOMException('full', 'QuotaExceededError')
      }
      return add.apply(this, args)
    }
  })
  await field.press('Enter')
  await expect(tab.getByRole('alert')).toContainText('Could not save')
  await expect(field).toHaveValue('Test')
  await tab.locator('dialog').getByText('Retry').click()
  await expect(field).toHaveCount(0)
  await tab.reload()
  await expect(tab.locator('aside').getByText('Unplaced')).toHaveText('Unplaced 1')
  await tab.locator('aside').getByText('Unplaced').click()
  await expect(tab.getByText('Place', { exact: true })).toHaveCount(1)
})
