import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { legacy } from './legacy'

const warning = 'Guest · Notes disappear when you close this tab'

test('registration checks length and confirmation before submitting', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Email and password' }).click()
  const confirm = page.getByLabel('Confirm password', { exact: true })
  await expect(confirm).toHaveCount(0)
  const create = page.getByRole('button', { name: 'Create account' })
  await create.click()
  await page.getByLabel('Email', { exact: true }).fill('reader@example.com')
  const password = page.getByLabel('Password', { exact: true })
  await password.fill('1234567')
  await confirm.fill('1234567')
  await create.click()
  const error = page.locator('dialog [role=alert]')
  await expect(error).toHaveText('Password must be at least 8 characters.')
  await page.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect(password).toHaveValue('1234567')
  await expect(confirm).toHaveAttribute('type', 'password')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await page.getByRole('button', { name: 'Show password confirmation' }).click()
  await expect(password).toHaveAttribute('type', 'password')
  await expect(confirm).toHaveAttribute('type', 'text')
  await password.fill('12345678')
  await expect(error).toHaveCount(0)
  await create.click()
  await expect(error).toHaveText('Passwords do not match.')
  await confirm.fill('12345678')
  const signup = page.waitForRequest('**/api/auth/sign-up/email')
  await create.click()
  const body = (await signup).postDataJSON()
  expect(body.password).toBe('12345678')
  expect(body).not.toHaveProperty('confirmPassword')
})

test('guest reload, capture and ZIP preserve the originals without sharing with a fresh tab', async ({
  page,
  context,
}) => {
  const requests: string[] = []
  context.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url())
  })
  await page.goto('/')
  await expect(page.getByText(warning)).toBeVisible()
  await page.mouse.dblclick(350, 300)
  await expect(page.locator('.tiptap')).toBeFocused()
  await page.keyboard.type('Guest idea')
  await expect(page.getByText(warning)).toBeVisible()
  await page.keyboard.press('Escape')
  const original = await page.screenshot({ clip: { x: 300, y: 240, width: 240, height: 120 } })
  await page
    .locator('.tools input')
    .setInputFiles({ name: 'idea.png', mimeType: 'image/png', buffer: original })
  await expect(page.locator('article.image img')).toBeVisible()
  await expect(page.getByText('Saving…')).toHaveCount(0)
  await page.goto('/capture')
  await expect(page.getByText(warning)).toBeVisible()
  const draft = page.getByLabel('Thought', { exact: true })
  await draft.fill('Unsent guest draft')
  await expect(page.getByText('Saving…')).toHaveCount(0)
  await page.reload()
  await expect(draft).toHaveValue('Unsent guest draft')
  const opened = context.waitForEvent('page')
  await page.evaluate(() => {
    window.open('/capture')
  })
  const peer = await opened
  await expect(peer.getByLabel('Thought', { exact: true })).toHaveValue('')
  await peer.keyboard.press('Escape')
  await expect(peer.locator('section.welcome')).toBeVisible()
  await peer.close()
  await draft.press('Enter')
  await expect(page.locator('dialog')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('article.note')).toHaveText('Guest idea')
  await expect(page.locator('aside').getByText('Unplaced 1')).toBeVisible()
  await page.getByRole('button', { name: 'Sign in & save' }).click()
  await expect(page.getByText(/notes and images in this tab will be saved/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Export ZIP' }).click()
  const file = page.waitForEvent('download')
  await page.locator('dialog').getByText('Export ZIP').click()
  const bytes = await readFile(await (await file).path())
  const zip = unzipSync(bytes)
  expect(Buffer.from(zip[Object.keys(zip).find((name) => name.startsWith('assets/'))!])).toEqual(
    original,
  )
  await page.close()
  const fresh = await context.newPage()
  await fresh.goto('/')
  await expect(fresh.locator('section.welcome')).toBeVisible()
  await fresh.getByTitle('Backup and restore').click()
  await fresh
    .locator('dialog input[type=file]')
    .setInputFiles({ name: 'guest.zip', mimeType: 'application/zip', buffer: bytes })
  await fresh.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(fresh.locator('article.note')).toHaveText('Guest idea')
  await expect(fresh.locator('article.image img')).toBeVisible()
  await expect(fresh.getByText(warning)).toBeVisible()
  expect(requests).toEqual([])
})

test('switching between an existing local notebook and a guest tab never shares content', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('section.welcome')).toBeVisible()
  await legacy(page)
  await page.mouse.dblclick(350, 300)
  await expect(page.locator('.tiptap')).toBeFocused()
  await page.keyboard.type('Legacy idea')
  await page.keyboard.press('Escape')
  await page.getByText('Sign in', { exact: true }).click()
  await page.getByText('Use guest session').click()
  await expect(page.getByText(warning)).toBeVisible()
  await expect(page.locator('article')).toHaveCount(0)
  await page.getByText('Sign in', { exact: true }).click()
  await page.getByText('Open local notebook').click()
  await expect(page.locator('article.note')).toHaveText('Legacy idea')
})
