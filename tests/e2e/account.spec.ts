// The business pages, signed in as a demo business made for this run (tests/helpers/demo.ts), and
// the owner's link for it. No Supabase login is created: the password page is only tried with a bad link.
import { expect, test, type Page } from '@playwright/test'
import { hashIp } from '@/lib/server/crypto'
import { makeDemo, removeDemo, signInAs, type Demo } from '../helpers/demo'
import { cleanup, db, marker, routeFromIp, testIp } from './db'
import { overflowing } from './overflow'

let demo: Demo
let token: string
let ownerToken: string
const loginKeys: string[] = []

test.beforeAll(async () => {
  demo = await makeDemo(db, marker)
  await db.from('companies').update({ email: `${marker}@example.com` }).eq('id', demo.companyId).throwOnError()
  token = (await signInAs(db, demo, 'customer')).token
  ownerToken = (await signInAs(db, demo, 'owner')).token
})
test.afterAll(async () => {
  await cleanup()
  await removeDemo(db, marker)
  if (loginKeys.length > 0) await db.from('rate_limits').delete().in('ip_hash', loginKeys).throwOnError()
})

const signIn = (page: Page, value = token) => page.context().addCookies([{ name: 'adc_session', value, url: 'http://localhost:3100' }])

/** Sends the page's own form posts from a test address, so their count can be deleted. */
async function fromTestIp(page: Page, path: string) {
  const ip = testIp(test.info().parallelIndex)
  loginKeys.push(hashIp(`login:${ip}`, process.env.IP_HASH_SALT!))
  await page.route(`**${path}`, (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } }))
}

test('without a login every page leads to the login, in its language', async ({ page }) => {
  for (const prefix of ['', '/es', '/vi'])
    for (const path of ['', '/request', '/sites', '/details']) {
      await page.goto(`${prefix}/account${path}`)
      await expect(page, prefix + path).toHaveURL(`${prefix}/account/login`)
    }
  await expect(page.locator('h1')).toHaveText('Đăng nhập doanh nghiệp')
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow')
  expect(await overflowing(page)).toEqual([])
})

test('a business is not let into the owner pages', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin')
  await expect(page).toHaveURL('/admin/login')
})

test('the business page leads to the login, and a wrong password says so', async ({ page }) => {
  await fromTestIp(page, '/account/login')
  await page.goto('/business')
  await page.getByRole('link', { name: 'Log in' }).click()
  await expect(page).toHaveURL('/account/login')
  await page.getByLabel('Email').fill('nobody@example.com')
  await page.getByLabel('Password').fill('not the password')
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page.locator('form').getByRole('alert')).toContainText('don’t match')
})

test('a business asks for a pickup with a photo, and the owner sees it', async ({ page }) => {
  const ids = await routeFromIp(page, testIp(test.info().parallelIndex))
  await signIn(page)
  await page.goto('/account')
  await expect(page.locator('.jobs > li')).toHaveCount(2)
  await expect(page.locator('.jobs > li').first()).toContainText('$350')
  expect(await overflowing(page)).toEqual([])

  await page.getByRole('link', { name: 'Request a pickup' }).click()
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByLabel('Site')).toHaveAccessibleDescription('Please fill this in.')
  await page.getByLabel('Site').selectOption({ label: '2400 Oak Ave, Houston, TX 77019' })
  await page.locator('#photos').setInputFiles('public/images/furniture.jpg')
  await page.getByLabel('Describe the load').fill('Two old doors')
  expect(await overflowing(page)).toEqual([])
  const send = page.getByRole('button', { name: 'Send request' })
  await expect(send).toBeEnabled({ timeout: 30_000 })
  await expect(page.locator('.thumb[data-status=done]')).toHaveCount(1, { timeout: 30_000 })
  await send.click()
  await expect(page).toHaveURL('/account?sent')
  await expect(page.getByText('We have your request.')).toBeVisible()
  await expect(page.locator('.jobs > li').first()).toContainText('Two old doors')
  await expect(page.locator('.jobs > li').first()).toContainText('Waiting for a price')

  await signIn(page, ownerToken)
  await page.goto(`/admin/requests/${ids[0]}`)
  await expect(page.locator('h1')).toHaveText(demo.name)
  await expect(page.getByText('2400 Oak Ave')).toBeVisible()
  await expect(page.locator('.shots img')).toHaveCount(1)
})

test('sites and details can be changed, in Spanish', async ({ page }) => {
  await signIn(page)
  await page.goto('/es/account/sites')
  await page.getByRole('button', { name: 'Agregar un sitio' }).click()
  await expect(page.locator('#address')).toHaveAttribute('aria-invalid', 'true')
  await page.locator('#address').fill('9 Prueba St, Houston, TX 77004')
  await page.getByRole('button', { name: 'Agregar un sitio' }).click()
  const row = page.locator('.sites li', { hasText: '9 Prueba St' })
  await expect(row).toBeVisible()
  await expect(page.locator('#address')).toHaveValue('')
  expect(await overflowing(page)).toEqual([])
  await row.getByRole('button').click()
  await expect(row).toHaveCount(0)

  await page.goto('/es/account/details')
  await page.locator('#phone').fill('123')
  await page.locator('#frequency').selectOption('monthly')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('#phone')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#phone')).toHaveValue('123')
  await expect(page.locator('#frequency')).toHaveValue('monthly')
  await page.locator('#phone').fill('713 555 0118')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByText('Guardado.')).toBeVisible()
  await page.reload()
  await expect(page.locator('#phone')).toHaveValue('(713) 555-0118')
  await expect(page.locator('#frequency')).toHaveValue('monthly')
  expect(await overflowing(page)).toEqual([])
})

test('the owner makes a login link, and turning a business off logs it out', async ({ page }) => {
  await signIn(page, ownerToken)
  await page.goto('/admin/businesses')
  const card = page.locator('.companies > li', { hasText: demo.name })
  await card.getByRole('button', { name: 'Make a login link' }).click()
  const link = card.getByLabel(/Send this link to/)
  await expect(link).toHaveValue(/^http:\/\/localhost:3100\/account\/password#[\w-]{43}$/)
  expect(await overflowing(page)).toEqual([])
  const url = await link.inputValue()

  await page.goto(url)
  await expect(page.locator('h1')).toHaveText('Pick a password')
  await fromTestIp(page, '/account/password')
  const pick = async (a: string, b: string) => {
    await page.getByLabel('New password').fill(a)
    await page.getByLabel('Same password again').fill(b)
    await page.getByRole('button', { name: 'Save and log in' }).click()
  }
  const alert = page.locator('form').getByRole('alert')
  await pick('one password', 'another password')
  await expect(alert).toContainText('different')
  await pick('short', 'short')
  await expect(alert).toContainText('at least 10')

  await page.goto('/admin/businesses')
  await card.getByRole('button', { name: 'Turn login off' }).click()
  await expect(card).toContainText('Login turned off.')
  await page.goto(`${url}`)
  await pick('long enough password', 'long enough password')
  await expect(alert).toContainText('expired or was already used')
  await signIn(page)
  await page.goto('/account')
  await expect(page).toHaveURL('/account/login')
  await signIn(page, ownerToken)
  await page.goto('/admin/businesses')
  await card.getByRole('button', { name: 'Turn login on' }).click()
  await expect(card.getByRole('button', { name: 'Turn login off' })).toBeVisible()
  // turning it back on doesn't bring the old session back
  await signIn(page)
  await page.goto('/account')
  await expect(page).toHaveURL('/account/login')
})

test('logging out', async ({ page }) => {
  // its own session: turning the business off above ended the shared one
  const token = (await signInAs(db, demo, 'customer')).token
  const signIn = (page: Page) => page.context().addCookies([{ name: 'adc_session', value: token, url: 'http://localhost:3100' }])
  await signIn(page)
  await page.goto('/vi/account')
  await page.getByRole('button', { name: 'Đăng xuất' }).click()
  await expect(page).toHaveURL('/vi/account/login')
  await signIn(page)
  await page.goto('/account')
  await expect(page).toHaveURL('/account/login')
})
