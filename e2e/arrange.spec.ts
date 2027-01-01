import { expect, test, type Page } from '@playwright/test'

async function write(p: Page, x: number, y: number, text: string) {
  await p.mouse.dblclick(x, y)
  await expect(p.locator('.tiptap')).toBeFocused()
  await p.keyboard.type(text)
  await p.keyboard.press('Escape')
  await expect(p.locator('article').filter({ hasText: text })).toBeVisible()
}
const positions = (p: Page) =>
  p.locator('article[data-card]').evaluateAll((cards) =>
    Object.fromEntries(
      cards.map((card) => {
        const { x, y } = card.getBoundingClientRect()
        return [card.textContent, [Math.round(x), Math.round(y)]]
      }),
    ),
  )

test.beforeEach(async ({ page: p }) => {
  await p.goto('/')
  await expect(p.locator('section.welcome')).toBeVisible()
  await write(p, 360, 200, 'First')
})
for (const layout of ['Flow', 'Tree', 'Grid'])
  test(`${layout} moves only the selection, undoes once and persists redo`, async ({ page: p }) => {
    await write(p, 740, 450, 'Second')
    await write(p, 1090, 290, 'Outside')
    await p.keyboard.press('Escape')
    await p.keyboard.down('Shift')
    await p.mouse.move(315, 150)
    await p.mouse.down()
    await p.mouse.move(1020, 560, { steps: 10 })
    await p.mouse.up()
    await p.keyboard.up('Shift')
    await expect(p.locator('.react-flow__node.selected')).toHaveCount(2)
    const before = await positions(p)
    await p.keyboard.press('Control+Shift+t')
    await expect(p.locator('dialog')).toBeVisible()
    await p.getByRole('button', { name: layout, exact: true }).click()
    await expect.poll(() => positions(p)).not.toEqual(before)
    const after = await positions(p)
    expect(after.Outside).toEqual(before.Outside)
    for (const axis of [0, 1])
      expect(
        Math.abs(after.First[axis] + after.Second[axis] - before.First[axis] - before.Second[axis]),
      ).toBeLessThanOrEqual(1)
    await p.keyboard.press('Control+z')
    await expect.poll(() => positions(p)).toEqual(before)
    await p.keyboard.press('Control+Shift+z')
    await expect.poll(() => positions(p)).toEqual(after)
    await expect(p.getByText('Saving…')).toHaveCount(0)
    await p.reload()
    await expect.poll(() => positions(p)).toEqual(after)
  })

test('overview cancels on blur, releases at pointer, and history does not undo edits', async ({
  page: p,
}) => {
  const before = await positions(p)
  await expect(p.locator('.minimap')).toHaveCount(0)
  await p.keyboard.press('m')
  await expect(p.getByLabel('Canvas minimap')).toBeVisible()
  await p.keyboard.down('z')
  await expect(p.locator('.temporary-overview')).toBeVisible()
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  await p.keyboard.up('z')
  await expect.poll(() => positions(p)).toEqual(before)
  await p.keyboard.down('z')
  await expect(p.locator('.temporary-overview')).toBeVisible()
  await p.mouse.move(720, 426)
  await p.keyboard.up('z')
  await expect.poll(async () => (await positions(p)).First?.[0]).toBe(600)
  await expect(p.getByLabel('Reset zoom')).toHaveText('100%')
  await p.keyboard.press('Control+[')
  await expect.poll(() => positions(p)).toEqual(before)
  await p.keyboard.press('Control+]')
  await expect.poll(async () => (await positions(p)).First?.[0]).toBe(600)
  await p.getByLabel('Canvas minimap').click({ position: { x: 30, y: 60 } })
  await expect.poll(async () => (await positions(p)).First?.[0]).toBeGreaterThan(600)
  await expect(p.getByText('Saving…')).toHaveCount(0)
  await p.reload()
  await expect(p.getByLabel('Canvas minimap')).toBeVisible()
})

test('edge snap and Alt bypass commit the preview', async ({ page: p }) => {
  await write(p, 760, 420, 'Second')
  for (const alt of [false, true]) {
    if (alt) await p.keyboard.down('Alt')
    await p.mouse.move(800, 450)
    await p.mouse.down()
    await p.mouse.move(404, 450, { steps: 8 })
    await p.mouse.up()
    if (alt) await p.keyboard.up('Alt')
    await expect.poll(async () => (await positions(p)).Second[0]).toBe(alt ? 364 : 360)
    await p.keyboard.press('Control+z')
    await expect.poll(async () => (await positions(p)).Second[0]).toBe(760)
  }
})
