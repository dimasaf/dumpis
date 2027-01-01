import { test, expect } from '@playwright/test'

test('both routes reopen and save text and images without a network', async ({
  page,
  context,
  baseURL,
}) => {
  const unexpected: string[] = []
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return
    if (
      url.origin !== baseURL ||
      request.method() !== 'GET' ||
      url.search ||
      (!['/', '/capture', '/index.html', '/sw.js'].includes(url.pathname) &&
        !url.pathname.startsWith('/assets/'))
    )
      unexpected.push(request.url())
  })
  // Routing disables the browser HTTP cache without bypassing the service worker.
  await context.route('**/*', (route) => {
    const request = route.request()
    return new URL(request.url()).origin === baseURL && request.method() === 'GET'
      ? route.continue()
      : route.abort()
  })
  await page.goto('/')
  const shell = page.locator('html')
  await expect(shell).toHaveAttribute('data-offline', 'ready')
  const onlineTitle = await page.title()
  expect(onlineTitle.trim()).not.toBe('')
  await context.setOffline(true)
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(page).toHaveTitle(onlineTitle)
  await expect(shell).toHaveAttribute('data-offline', 'ready')
  await expect(page.locator('section.welcome')).toBeVisible()
  expect(
    await page.evaluate(async () => (await document.fonts.load('14px "Geist Variable"')).length),
  ).toBeGreaterThan(0)

  await page.mouse.dblclick(310, 300)
  await expect(page.locator('.tiptap')).toBeFocused()
  await page.keyboard.type('A local note')
  await page.keyboard.press('Escape')
  const buffer = await page.screenshot({ clip: { x: 10, y: 20, width: 600, height: 300 } })
  await page
    .locator('.tools input')
    .setInputFiles({ name: 'local.png', mimeType: 'image/png', buffer })
  await expect(page.locator('article.image img')).toBeVisible()
  await expect(page.getByText('Saving…')).toHaveCount(0)

  expect((await page.goto('/capture'))?.fromServiceWorker()).toBe(true)
  await expect(page).toHaveTitle(onlineTitle)
  await expect(page.getByLabel('Thought', { exact: true })).toBeVisible()
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(shell).toHaveAttribute('data-offline', 'ready')
  const thought = page.getByLabel('Thought', { exact: true })
  await thought.fill('Captured offline')
  await thought.press('Enter')
  await expect(page.locator('dialog')).toHaveCount(0)

  expect((await page.goto('/'))?.fromServiceWorker()).toBe(true)
  await expect(page.locator('article.note')).toHaveText('A local note')
  await page.locator('article.image img').dblclick()
  await expect(page.locator('dialog img')).toHaveJSProperty('naturalWidth', 600)
  await page.keyboard.press('Escape')
  await page.locator('aside').getByText('Unplaced').click()
  await expect(page.getByText('Captured offline')).toBeVisible()
  expect(unexpected).toEqual([])
})

test('an incomplete cache never enables offline readiness', async ({ page, context }) => {
  await context.route('**/index.html', (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-offline', 'failed')
  await expect(page.locator('section.welcome')).toBeVisible()
})
