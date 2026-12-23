import { test, expect } from '@playwright/test'

for (const [width, height] of [
  [1882, 836],
  [1440, 900],
  [1024, 768],
]) {
  test('visual fixtures ' + width, async ({ page }) => {
    const snapshot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(300)
      await page.screenshot({
        path: 'docs/screens/' + width + '-' + name + '.png',
        animations: 'disabled',
      })
    }
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.getByText('What’s on your mind?')).toBeVisible()
    await expect(page.locator('aside')).toHaveCSS('width', '232px')
    await expect(page.locator('.surface')).toHaveCSS('background-size', '36px 36px')
    await snapshot('empty')
    const x = Math.round(width * 0.29),
      y = Math.round(height * 0.37),
      right = x + 355
    await page.mouse.dblclick(x, y)
    await expect(page.locator('.tiptap')).toBeFocused()
    await page.keyboard.type('# Music player')
    await page.keyboard.press('Enter')
    await page.keyboard.type('What if it felt like an old radio?')
    await page.keyboard.press('Escape')
    await page.getByLabel('Connect right').hover()
    await page.mouse.down()
    await page.mouse.move(right, y - 75, { steps: 16 })
    await page.mouse.up()
    await expect(page.locator('.tiptap')).toBeFocused()
    await page.keyboard.type('One dial for volume. Scroll to tune.')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Control+g')
    await page.getByLabel('Group name').fill('Music Player')
    await page.getByText('Save', { exact: true }).click()
    await page.mouse.dblclick(right, y + 160)
    await expect(page.locator('.tiptap')).toBeFocused()
    await page.keyboard.type('# Analog controls')
    await page.keyboard.press('Enter')
    await page.keyboard.type('[] Test a warmer glow')
    await page.keyboard.press('Escape')
    await page.mouse.click(width - 40, 140)
    await expect(page.locator('.react-flow__edge')).toHaveCount(1)
    await snapshot('main')
    await page.locator('aside').getByText('Music Player').dblclick()
    await expect(page.getByText('Exit focus')).toBeVisible()
    await snapshot('focus')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+Shift+Space')
    await page.getByLabel('Thought', { exact: true }).fill('Try a warmer glow on the radio dial')
    await page.getByLabel('Destination').selectOption({ label: '#Music Player' })
    await expect(page.getByText('Save', { exact: true })).toBeInViewport()
    await snapshot('capture')
    await page.keyboard.press('Escape')
    await page.getByText('Analog controls', { exact: true }).dblclick()
    await expect(page.locator('.tiptap')).toBeFocused()
    await page.getByTitle('Card color').click()
    await expect(page.getByTitle('Sage')).toBeVisible()
    await snapshot('edit')
  })
}
