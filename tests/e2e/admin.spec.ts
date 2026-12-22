// The owner's pages, signed in as a demo owner made for this run (tests/helpers/demo.ts), so no
// real request is ever opened and no Supabase login is created.
import { expect, test, type Page } from '@playwright/test'
import { hashIp } from '@/lib/server/crypto'
import { makeDemo, removeDemo, signInAs, type Demo } from '../helpers/demo'
import { db, marker, testIp } from './db'
import { overflowing } from './overflow'

let demo: Demo
let token: string
const loginKeys: string[] = []

test.beforeAll(async () => {
  demo = await makeDemo(db, marker)
  token = (await signInAs(db, demo, 'owner')).token
})
test.afterAll(async () => {
  await removeDemo(db, marker)
  if (loginKeys.length > 0) await db.from('rate_limits').delete().in('ip_hash', loginKeys).throwOnError()
})

const signIn = (page: Page) => page.context().addCookies([{ name: 'adc_session', value: token, url: 'http://localhost:3100' }])

test('without a login every page leads to the login page', async ({ page }) => {
  for (const path of ['/admin', '/admin/businesses', `/admin/requests/${demo.ids.new}`]) {
    await page.goto(path)
    await expect(page, path).toHaveURL('/admin/login')
  }
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow')
  await page.context().addCookies([{ name: 'adc_session', value: 'made-up', url: 'http://localhost:3100' }])
  await page.goto('/admin')
  await expect(page).toHaveURL('/admin/login')
})

test('a wrong password says so and keeps the email', async ({ page }) => {
  const ip = testIp(test.info().parallelIndex)
  loginKeys.push(hashIp(`login:${ip}`, process.env.IP_HASH_SALT!))
  await page.route('**/admin/login', (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } }))
  await page.goto('/admin/login')
  await page.getByLabel('Email').fill('nobody@example.com')
  await page.getByLabel('Password').fill('not the password')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.locator('form').getByRole('alert')).toContainText('don’t match')
  await expect(page.getByLabel('Email')).toHaveValue('nobody@example.com')
  await expect(page.getByLabel('Password')).toHaveValue('')
})

test('the owner prices and schedules a request', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin')
  await expect(page.getByText('Demo login')).toBeVisible()
  expect(await overflowing(page)).toEqual([])
  const row = page.locator(`a[href="/admin/requests/${demo.ids.new}"]`)
  await expect(row).toContainText('Maria Sample')
  await row.click()

  await expect(page.locator('h1')).toHaveText('Maria Sample')
  await expect(page.getByRole('link', { name: '(713) 555-0111' })).toHaveAttribute('href', 'tel:+17135550111')
  await expect.poll(() => page.locator('.shots img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  expect(await overflowing(page)).toEqual([])

  // quoted needs a price; what was typed stays
  await page.getByRole('radio', { name: 'Quoted' }).check()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByLabel('Price in dollars')).toHaveAccessibleDescription('Add the price you quoted.')
  await expect(page.getByRole('radio', { name: 'Quoted' })).toBeChecked()

  await page.getByRole('radio', { name: 'Scheduled' }).check()
  await page.getByLabel('Price in dollars').fill('$1,250.50')
  await page.getByLabel('Pickup date').fill('2027-01-04')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Scheduled' })).toBeChecked()

  await page.goto('/admin?status=scheduled')
  await expect(row).toContainText('$1,250.50')
  await expect(row).toContainText('Mon, Jan 4')
  await page.goto('/admin?status=new')
  await expect(row).toHaveCount(0)
})

test('the owner approves a business', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin/businesses')
  expect(await overflowing(page)).toEqual([])
  await page.locator(`a[href="/admin/requests/${demo.applicationId}"]`).click()
  await expect(page.locator('h1')).toHaveText('Sample Property Group')
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.getByRole('heading', { name: 'Declined' })).toBeVisible()
  await page.getByRole('button', { name: 'Put back' }).click()
  await expect(page.getByRole('heading', { name: 'Approve this business?' })).toBeVisible()
  await page.getByRole('button', { name: 'Approve' }).click()
  await expect(page).toHaveURL('/admin/businesses')
  await expect(page.locator(`a[href="/admin/requests/${demo.applicationId}"]`)).toHaveCount(0)
  await expect(page.locator('.companies li.card', { hasText: 'Sample Property Group' }).first()).toContainText('815 Pine Rd')
})

test('a request that is not there is a 404', async ({ page }) => {
  await signIn(page)
  expect((await page.goto('/admin/requests/00000000-0000-0000-0000-000000000000'))!.status()).toBe(404)
})

// last: it ends the shared session
test('logging out ends the session everywhere', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin')
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL('/admin/login')
  await signIn(page)
  await page.goto('/admin')
  await expect(page).toHaveURL('/admin/login')
})
