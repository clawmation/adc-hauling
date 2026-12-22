// Runs in the phone project only (see playwright.config.ts). Every request these tests start is
// real and lands in the production project, so tests/e2e/db.ts tags, tracks and deletes it.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import en from '@/i18n/dictionaries/en.json' with { type: 'json' }
import es from '@/i18n/dictionaries/es.json' with { type: 'json' }
import vi from '@/i18n/dictionaries/vi.json' with { type: 'json' }
import { site } from '@/config/site'
import { BUCKET, photoPath, thumbPath } from '@/lib/server/photo-storage'
import { cleanup, db, getRow, outboxFor, testIp, routeFromIp, waitNotified } from './db'
import { FIXTURES } from './global-setup'
import { overflowing } from './overflow'

const big = join(FIXTURES, 'big.jpg')
const small = join(FIXTURES, 'small.jpg')
const broken = join(FIXTURES, 'broken.heic')
const notes = join(FIXTURES, 'notes.txt')

const dicts = { en, es, vi }
const prefix = { en: '', es: '/es', vi: '/vi' }

test.afterAll(cleanup)

/** Opens the quote page with this test's own IP on every /api/quotes request. */
async function open(page: Page, lang: 'en' | 'es' | 'vi' = 'en', query = '') {
  const ids = await routeFromIp(page, testIp(test.info().parallelIndex))
  await page.goto(`${prefix[lang]}/quote${query}`)
  return ids
}

const tile = (page: Page, name: string) => page.locator('.thumb-cell', { hasText: name })

/** Waits until no photo is still being prepared or uploaded. */
async function settled(page: Page) {
  await expect(page.locator('.thumb[data-status="preparing"], .thumb[data-status="uploading"]')).toHaveCount(0, { timeout: 60_000 })
}

async function fillStep1(page: Page, lang: 'en' | 'es' | 'vi', files: string[]) {
  const t = dicts[lang].quote
  await page.getByLabel(t.photos.add, { exact: false }).setInputFiles(files)
  await page.getByLabel(t.description).fill('Sofa góc, hai tấm nệm')
  await page.getByLabel(t.zip).fill('02134')
}

for (const lang of ['en', 'es', 'vi'] as const)
  test(`quote request end to end (${lang})`, async ({ page }) => {
    const t = dicts[lang]
    const ids = await open(page, lang)
    await fillStep1(page, lang, [big, small])
    await page.getByRole('button', { name: t.quote.continue }).click()
    await page.locator('#name').fill('Lan Nguyen')
    await page.locator('#phone').fill('(555) 555-0100')
    await page.getByRole('textbox', { name: t.quote.email }).fill('lan@example.com')
    await expect(page.getByRole('button', { name: t.quote.send })).toBeEnabled({ timeout: 60_000 })
    await page.getByRole('button', { name: t.quote.send }).click()
    await expect(page).toHaveURL(`${prefix[lang]}/quote/sent`)
    await expect(page.locator('h1')).toHaveText(t.sent.heading)

    expect(ids).toHaveLength(1)
    const id = ids[0]
    await waitNotified(id)
    const row = await getRow(id)
    expect(row).toMatchObject({ locale: lang, kind: 'home', zip: '02134', phone: '+15555550100' })
    const { count } = await db.from('quote_photos').select('id', { count: 'exact', head: true }).eq('quote_id', id)
    expect(count).toBe(2)

    const mails = outboxFor(id)
    expect(mails.find((m) => m.idempotencyKey.startsWith(`quote-customer/${id}/`))!.subject).toBe(t.email.subject)
    expect(mails.find((m) => m.idempotencyKey.startsWith(`quote-owner/${id}/`))!.text).toContain(
      { en: 'Language: English', es: 'Language: Spanish', vi: 'Language: Vietnamese' }[lang],
    )
  })

test('resized upload is at most 2000px', async ({ page }) => {
  const ids = await open(page)
  await page.getByLabel(en.quote.photos.add, { exact: false }).setInputFiles([big])
  await expect(page.locator('.thumb[data-status="done"]')).toHaveCount(1, { timeout: 60_000 })
  expect(ids).toHaveLength(1)
  const download = async (path: string) => {
    const { data, error } = await db.storage.from(BUCKET).download(path)
    expect(error).toBeNull()
    return jpegSize(Buffer.from(await data!.arrayBuffer()))
  }
  // the 4032x3024 photo arrives at 2000 px on the long edge, with a 400 px thumbnail
  expect(await download(photoPath(ids[0], 0, 'jpg'))).toEqual({ width: 2000, height: 1500 })
  expect(await download(thumbPath(ids[0], 0))).toEqual({ width: 400, height: 300 })
})

test('?for=business preselects A business', async ({ page }) => {
  await open(page, 'en', '?for=business')
  await expect(page.getByRole('radio', { name: en.quote.kindBusiness })).toBeChecked()
  await page.goto('/vi/quote?for=other')
  await expect(page.getByRole('radio', { name: vi.quote.kindHome })).toBeChecked()
})

test('quote page has no sideways scroll at 320 in every language', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  for (const lang of ['en', 'es', 'vi'] as const) {
    const t = dicts[lang].quote
    await open(page, lang)
    expect(await overflowing(page)).toEqual([])
    await fillStep1(page, lang, [small, notes])
    await expect(tile(page, 'notes.txt')).toContainText(t.photos.notImage)
    await settled(page)
    expect(await overflowing(page)).toEqual([])
    await page.getByRole('button', { name: t.continue }).click()
    await expect(page.getByRole('heading', { name: t.detailsHeading })).toBeFocused()
    expect(await overflowing(page)).toEqual([])
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('only a missing or bad ZIP code stops step 1', async ({ page }) => {
  const t = en.quote
  await open(page)
  const zip = page.getByLabel(t.zip)
  for (const value of ['', '9410']) {
    await zip.fill(value)
    await page.getByRole('button', { name: t.continue }).click()
    await expect(zip).toBeFocused()
    await expect(zip).toHaveAccessibleDescription(en.formErrors.zip)
    await expect(page.locator('#step1 [aria-invalid="true"]')).toHaveCount(1)
  }
})

for (const lang of ['en', 'es', 'vi'] as const)
  test(`a request with only a ZIP code, name and phone is sent (${lang})`, async ({ page }) => {
    const t = dicts[lang]
    const ids = await open(page, lang)
    await page.getByLabel(t.quote.zip).fill('02134')
    await page.getByRole('button', { name: t.quote.continue }).click()
    // step 2 will not send without a way to reach the customer
    await page.getByRole('button', { name: t.quote.send }).click()
    await expect(page.locator('#name')).toBeFocused()
    await expect(page.locator('#name')).toHaveAccessibleDescription(t.formErrors.required)
    await expect(page.locator('#phone')).toHaveAccessibleDescription(t.formErrors.phone)
    await expect(page.locator('#step2 [aria-invalid="true"]')).toHaveCount(2)
    await page.locator('#name').fill('Lan Nguyen')
    await page.locator('#phone').fill('(555) 555-0100')
    // choosing email makes the email needed too
    await page.getByRole('radio', { name: t.quote.contactEmail }).check()
    await page.getByRole('button', { name: t.quote.send }).click()
    await expect(page.locator('#email')).toBeFocused()
    await expect(page.locator('#email')).toHaveAccessibleDescription(t.formErrors.emailNeeded)
    await page.getByRole('radio', { name: t.quote.contactText }).check()
    await page.getByRole('button', { name: t.quote.send }).click()
    await expect(page).toHaveURL(`${prefix[lang]}/quote/sent`)
    expect(ids).toHaveLength(1)
    await waitNotified(ids[0])
    expect(await getRow(ids[0])).toMatchObject({ zip: '02134', name: 'Lan Nguyen', phone: '+15555550100', email: null, address: null, description: null })
    // no address to write to, so only the owner hears about it
    expect(outboxFor(ids[0]).map((m) => m.idempotencyKey.split('/')[0])).toEqual(['quote-owner'])
  })

test('back keeps step 1 values', async ({ page }) => {
  const t = en.quote
  await open(page)
  await fillStep1(page, 'en', [small])
  await page.getByLabel(t.date, { exact: false }).fill('2099-01-15')
  await page.getByRole('radio', { name: t.kindBusiness }).check()
  await page.getByRole('button', { name: t.continue }).click()
  await expect(page.locator('.steps li').nth(1)).toHaveAttribute('aria-current', 'step')
  await page.locator('#name').fill('Lan Nguyen')
  await page.getByRole('button', { name: t.back }).click()
  await expect(page.getByRole('heading', { name: t.jobHeading })).toBeFocused()
  await expect(page.locator('.steps li').first()).toHaveAttribute('aria-current', 'step')
  await expect(page.getByLabel(t.description)).toHaveValue('Sofa góc, hai tấm nệm')
  await expect(page.getByLabel(t.zip)).toHaveValue('02134')
  await expect(page.getByLabel(t.date, { exact: false })).toHaveValue('2099-01-15')
  await expect(page.getByRole('radio', { name: t.kindBusiness })).toBeChecked()
  await expect(tile(page, 'small.jpg')).toBeVisible()
  await page.getByRole('button', { name: t.continue }).click()
  await expect(page.locator('#name')).toHaveValue('Lan Nguyen')
  await settled(page)
})

test('the preferred date cannot be before the local today', async ({ page }) => {
  await open(page)
  const today = await page.evaluate(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  await expect(page.getByLabel(en.quote.date, { exact: false })).toHaveAttribute('min', today)
})

test('non-image and broken files', async ({ page }) => {
  const t = en.quote
  await open(page)
  await page.getByLabel(t.photos.add, { exact: false }).setInputFiles([notes, broken])
  await expect(tile(page, 'notes.txt').locator('.thumb')).toHaveAttribute('data-status', 'rejected')
  await expect(tile(page, 'notes.txt')).toContainText(t.photos.notImage)
  await expect(tile(page, 'broken.heic').locator('.thumb')).toHaveAttribute('data-status', 'done', { timeout: 60_000 })
  await tile(page, 'notes.txt').getByRole('button', { name: t.photos.remove }).click()
  await expect(tile(page, 'notes.txt')).toHaveCount(0)
})

test('upload failure can be retried', async ({ page }) => {
  const t = en.quote
  const ids = await open(page)
  await page.route('**/storage/v1/object/upload/sign/**', (route) => route.abort(), { times: 1 })
  await fillStep1(page, 'en', [small])
  const retry = tile(page, 'small.jpg').getByRole('button', { name: t.photos.retry })
  await expect(retry).toBeVisible({ timeout: 60_000 })
  await expect(tile(page, 'small.jpg').locator('.thumb')).toHaveAttribute('data-status', 'failed')

  await page.getByRole('button', { name: t.continue }).click()
  await page.locator('#name').fill('Lan Nguyen')
  await page.locator('#phone').fill('555.555.0100')
  await expect(page.getByRole('button', { name: t.send })).toBeDisabled()
  await expect(page.getByText(t.photos.someFailed)).toBeVisible()
  await expect(page.getByRole('button', { name: t.photos.retryAll })).toBeVisible()

  await page.getByRole('button', { name: t.back }).click()
  await retry.click()
  await expect(tile(page, 'small.jpg').locator('.thumb')).toHaveAttribute('data-status', 'done', { timeout: 60_000 })
  await page.getByRole('button', { name: t.continue }).click()
  await expect(page.getByRole('button', { name: t.send })).toBeEnabled()
  await expect(page.locator('#name')).toHaveValue('Lan Nguyen')
  expect(ids).toHaveLength(1)
})

test('expired request shows the re-add or call message', async ({ page }) => {
  const t = en.quote
  await open(page)
  await page.route('**/api/quotes/*/submit', (route) => route.fulfill({ status: 410, json: { error: 'expired' } }))
  await fillStep1(page, 'en', [small])
  await page.getByRole('button', { name: t.continue }).click()
  await page.locator('#name').fill('Lan Nguyen')
  await page.locator('#phone').fill('+1 555 555 0100')
  await expect(page.getByRole('button', { name: t.send })).toBeEnabled({ timeout: 60_000 })
  await page.getByRole('button', { name: t.send }).click()

  const alert = page.locator('form').getByRole('alert')
  const [before] = t.expired.split('{phone}')
  await expect(alert).toContainText(before.trim())
  await expect(alert.getByRole('link', { name: site.phone.display })).toHaveAttribute('href', `tel:${site.phone.tel}`)
  // the form is usable again; the photos are gone, so they are added again; the typed details stay
  await expect(page.locator('#photos')).toBeEnabled()
  await expect(page.locator('#name')).toBeEnabled()
  await expect(page.locator('.thumb-cell')).toHaveCount(0)
  await expect(page.getByLabel(t.description)).toHaveValue('Sofa góc, hai tấm nệm')
  await expect(page.locator('#name')).toHaveValue('Lan Nguyen')
  await expect(page.locator('#phone')).toHaveValue('+1 555 555 0100')
})

test('a request that expires while a photo uploads goes back to step 1, like an expired send', async ({ page }) => {
  const t = en.quote
  await open(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  // the photo's slot request waits until the visitor is on step 2, then answers that the request expired
  await page.route('**/api/quotes', async (route) => {
    if (route.request().postDataJSON()?.action !== 'more') return route.fallback()
    await held
    await route.fulfill({ status: 410, json: { error: 'expired' } })
  })
  await fillStep1(page, 'en', [small])
  await page.getByRole('button', { name: t.continue }).click()
  await expect(page.getByRole('heading', { name: t.detailsHeading })).toBeFocused()
  release()

  await expect(page.getByRole('heading', { name: t.jobHeading })).toBeFocused()
  await expect(page.locator('.steps li').first()).toHaveAttribute('aria-current', 'step')
  await expect(page.locator('form').getByRole('alert')).toContainText(t.expired.split('{phone}')[0].trim())
  await expect(page.locator('.thumb-cell')).toHaveCount(0)
  await expect(page.getByLabel(t.description)).toHaveValue('Sofa góc, hai tấm nệm')
})

test('the form is locked while the request is sending', async ({ page }) => {
  const t = en.quote
  const ids = await open(page)
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  // held here, then handed on to the route that adds this test's IP, and on to the real server
  await page.route('**/api/quotes/*/submit', async (route) => {
    await held
    await route.fallback()
  })
  await fillStep1(page, 'en', [small])
  await page.getByRole('button', { name: t.continue }).click()
  await page.locator('#name').fill('Lan Nguyen')
  await page.locator('#phone').fill('(555) 555-0100')
  await expect(page.getByRole('button', { name: t.send })).toBeEnabled({ timeout: 60_000 })
  await page.getByRole('button', { name: t.send }).click()

  await expect(page.locator('form').getByRole('status')).toHaveText(t.sending)
  await expect(page.getByRole('button', { name: t.back })).toBeDisabled()
  await expect(page.getByRole('button', { name: t.send })).toBeDisabled()
  await expect(page.locator('#photos')).toBeDisabled()
  await expect(page.locator('#name')).toBeDisabled()
  await expect(page.getByRole('radio', { name: t.contactCall })).toBeDisabled()

  release()
  await expect(page).toHaveURL('/quote/sent')
  expect(ids).toHaveLength(1)
  await waitNotified(ids[0])
})

test('cleanup finds a request whose start the test never saw', async ({ request }) => {
  // A start sent past the page's route, so its id is never tagged or tracked: like a start cut off
  // mid-flight. Cleanup must still find it, by this run's test-IP hash, and delete it.
  const res = await request.post('/api/quotes', {
    headers: { 'x-forwarded-for': testIp(test.info().parallelIndex) },
    data: { action: 'start', form: 'quote', locale: 'en', website: '', photos: [] },
  })
  expect(res.status()).toBe(200)
  const { quoteId } = (await res.json()) as { quoteId: string }
  await cleanup()
  const { count } = await db.from('quote_requests').select('id', { count: 'exact', head: true }).eq('id', quoteId)
  expect(count).toBe(0)
})

/** Width and height from a JPEG's start-of-frame marker. */
function jpegSize(b: Buffer): { width: number; height: number } {
  let i = 2
  while (i < b.length) {
    const marker = b[i + 1]
    const len = b.readUInt16BE(i + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
    i += 2 + len
  }
  throw new Error('no SOF marker')
}
