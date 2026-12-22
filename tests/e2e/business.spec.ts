// Runs in the phone project only (see playwright.config.ts). Every request these tests start is
// real and lands in the production project, so tests/e2e/db.ts tags, tracks and deletes it.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import en from '@/i18n/dictionaries/en.json' with { type: 'json' }
import es from '@/i18n/dictionaries/es.json' with { type: 'json' }
import vi from '@/i18n/dictionaries/vi.json' with { type: 'json' }
import { cleanup, db, getRow, outboxFor, routeFromIp, testIp, waitNotified } from './db'
import { FIXTURES } from './global-setup'
import { overflowing } from './overflow'

const small = join(FIXTURES, 'small.jpg')
const dicts = { en, es, vi }
const prefix = { en: '', es: '/es', vi: '/vi' }

test.afterAll(cleanup)

/** Opens the business page with this test's own IP on every /api/quotes request. */
async function open(page: Page, lang: 'en' | 'es' | 'vi' = 'en') {
  const ids = await routeFromIp(page, testIp(test.info().parallelIndex))
  await page.goto(`${prefix[lang]}/business`)
  return ids
}

/** Everything but email, so a test can leave it out. */
async function fillAll(page: Page, lang: 'en' | 'es' | 'vi', email: string | null = 'ops@example.com') {
  const t = dicts[lang].businessForm
  await page.getByLabel(t.company, { exact: true }).fill('Harbor Property Group')
  await page.getByLabel(t.name, { exact: true }).fill('Lan Nguyen')
  await page.getByLabel(t.phone, { exact: true }).fill('(555) 555-0100')
  if (email) await page.getByLabel(t.email, { exact: true }).fill(email)
  await page.getByLabel(t.siteCount, { exact: true }).fill('2')
  await page.getByLabel(t.sites, { exact: false }).fill('12 Main St, 95112\n40 Oak Ave, 95113')
  await page.getByLabel(t.frequency, { exact: true }).selectOption('weekly')
  await page.getByLabel(t.material, { exact: false }).fill('Drywall and carpet')
}

for (const lang of ['en', 'es', 'vi'] as const)
  test(`business account without photos (${lang})`, async ({ page }) => {
    const t = dicts[lang].businessForm
    const ids = await open(page, lang)
    await fillAll(page, lang)
    await page.getByRole('button', { name: t.send }).click()
    await expect(page).toHaveURL(`${prefix[lang]}/quote/sent?for=business`)
    await expect(page.locator('h1')).toHaveText(dicts[lang].sent.heading)
    // the sent page speaks to a business: no photos to look at, no contact choice to honour
    await expect(page.locator('main')).toContainText(dicts[lang].sent.businessReply)
    await expect(page.locator('main')).not.toContainText(dicts[lang].sent.reply)

    expect(ids).toHaveLength(1)
    await waitNotified(ids[0])
    expect((await getRow(ids[0])).kind).toBe('business_account')
    const owner = outboxFor(ids[0]).find((m) => m.idempotencyKey.startsWith(`quote-owner/${ids[0]}/`))!
    expect(owner.subject.startsWith('Business account:')).toBe(true)
    expect(owner.text).toContain('Drywall and carpet')
    const { count } = await db.from('quote_photos').select('id', { count: 'exact', head: true }).eq('quote_id', ids[0])
    expect(count).toBe(0)
  })

test('a request with the hidden bot field filled in is refused', async ({ page }) => {
  const t = en.businessForm
  const ids = await open(page)
  await fillAll(page, 'en')
  const trap = page.locator('input[name="website"]')
  await expect(trap).not.toBeInViewport()
  await trap.evaluate((el: HTMLInputElement) => { el.value = 'https://spam.example' })
  const refused = page.waitForResponse((r) => r.url().endsWith('/api/quotes'))
  await page.getByRole('button', { name: t.send }).click()
  expect((await refused).status()).toBe(400)
  await expect(page.locator('.form-alert')).toBeVisible()
  expect(ids).toHaveLength(0)
})

test('business account with one photo', async ({ page }) => {
  const t = en.businessForm
  const ids = await open(page)
  await page.getByLabel(en.quote.photos.add, { exact: false }).setInputFiles([small])
  await expect(page.locator('.thumb[data-status="done"]')).toHaveCount(1, { timeout: 60_000 })
  await fillAll(page, 'en')
  await page.getByLabel(t.notes, { exact: false }).fill('Gate code at the office')
  await expect(page.getByRole('button', { name: t.send })).toBeEnabled()
  await page.getByRole('button', { name: t.send }).click()
  await expect(page).toHaveURL('/quote/sent?for=business')

  expect(ids).toHaveLength(1)
  await waitNotified(ids[0])
  const { count } = await db.from('quote_photos').select('id', { count: 'exact', head: true }).eq('quote_id', ids[0])
  expect(count).toBe(1)
  expect(outboxFor(ids[0]).find((m) => m.idempotencyKey.startsWith(`quote-owner/${ids[0]}/`))!.subject).toMatch(/^Business account:/)
})

test('email is required on the business form', async ({ page }) => {
  const t = en.businessForm
  const ids = await open(page)
  await fillAll(page, 'en', null)
  await page.getByRole('button', { name: t.send }).click()
  const email = page.locator('#b-email')
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription(en.formErrors.emailNeeded)
  await expect(page).toHaveURL('/business')
  // nothing was started for a form that failed its own checks
  expect(ids).toHaveLength(0)
})

test('number of sites must be 1 to 50, and the first bad field is focused', async ({ page }) => {
  const t = en.businessForm
  await open(page)
  await page.getByRole('button', { name: t.send }).click()
  await expect(page.locator('#b-company')).toBeFocused()
  await expect(page.locator('#b-sitecount')).toHaveAccessibleDescription(en.formErrors.siteCount)
  await expect(page.locator('#b-frequency')).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel(t.company, { exact: true }).fill('Harbor')
  await page.getByLabel(t.name, { exact: true }).fill('Lan')
  await page.getByLabel(t.phone, { exact: true }).fill('5555550100')
  await page.getByLabel(t.email, { exact: true }).fill('a@example.com')
  await page.getByLabel(t.siteCount, { exact: true }).fill('51')
  await page.getByLabel(t.frequency, { exact: true }).selectOption('monthly')
  await page.getByRole('button', { name: t.send }).click()
  await expect(page.locator('#b-sitecount')).toBeFocused()
  await expect(page.locator('#b-sitecount')).toHaveAccessibleDescription(en.formErrors.siteCount)
})

test('business page has no sideways scroll at 320 in every language', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  for (const lang of ['en', 'es', 'vi'] as const) {
    await open(page, lang)
    await page.locator('#business-form').scrollIntoViewIfNeeded()
    await expect(page.getByLabel(dicts[lang].businessForm.company, { exact: true })).toBeVisible()
    expect(await overflowing(page)).toEqual([])
    await page.getByRole('button', { name: dicts[lang].businessForm.send }).click()
    expect(await overflowing(page)).toEqual([])
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('the form is locked while the request is sending', async ({ page }) => {
  const t = en.businessForm
  const ids = await open(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/quotes/*/submit', async (route) => {
    await held
    await route.fallback()
  })
  await fillAll(page, 'en')
  await page.getByRole('button', { name: t.send }).click()
  await expect(page.locator('form').getByRole('status')).toHaveText(t.sending)
  await expect(page.getByRole('button', { name: t.send })).toBeDisabled()
  await expect(page.locator('#b-company')).toBeDisabled()
  await expect(page.locator('#photos')).toBeDisabled()
  await expect(page.locator('#b-frequency')).toBeDisabled()

  release()
  await expect(page).toHaveURL('/quote/sent?for=business')
  expect(ids).toHaveLength(1)
  await waitNotified(ids[0])
})

test('an expired request keeps the typed text and shows the call message', async ({ page }) => {
  const t = en.businessForm
  const ids = await open(page)
  await page.route('**/api/quotes/*/submit', (route) => route.fulfill({ status: 410, json: { error: 'expired' } }))
  await fillAll(page, 'en')
  await page.getByRole('button', { name: t.send }).click()
  await expect(page.locator('form').getByRole('alert')).toContainText(t.expired.split('{phone}')[0].trim())
  await expect(page.locator('#b-company')).toBeEnabled()
  await expect(page.locator('#b-company')).toHaveValue('Harbor Property Group')
  expect(ids).toHaveLength(1)
})
