import { expect, test } from '@playwright/test'

for (const [path, lang, name] of [
  ['/', 'en', 'English'],
  ['/es', 'es', 'Español'],
  ['/vi', 'vi', 'Tiếng Việt'],
] as const) {
  test(`shell ${path}`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    for (const l of ['en', 'es', 'vi']) await expect(page.locator(`link[rel=alternate][hreflang=${l}]`)).toHaveCount(1)
    await expect(page.locator('.lang summary')).toContainText(name)
    await expect(page.locator('.lang a[aria-current]')).toHaveText(name)
    // the next/font face is the one that renders, not the system fallback
    const font = await page.evaluate(async () => {
      await document.fonts.ready
      const family = getComputedStyle(document.body).fontFamily
      const first = family.split(',')[0].trim()
      return { family, loaded: document.fonts.check(`16px ${first}`) && [...document.fonts].some((f) => f.status === 'loaded' && family.includes(f.family.replace(/"/g, ''))) }
    })
    expect(font.family).toContain('Inter Tight')
    expect(font.loaded).toBe(true)
  })
}
test('the language menu opens, closes and keeps the page', async ({ page }) => {
  await page.goto('/quote')
  const summary = page.locator('.lang summary')
  const spanish = page.getByRole('link', { name: 'Español' })
  await expect(spanish).toBeHidden()
  await summary.click()
  await expect(spanish).toBeVisible()
  const box = (await page.locator('.lang ul').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)

  await page.keyboard.press('Escape')
  await expect(spanish).toBeHidden()
  await expect(summary).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(spanish).toBeVisible()
  await page.locator('h1').click()
  await expect(spanish).toBeHidden()

  await summary.click()
  await spanish.click()
  await expect(page).toHaveURL('/es/quote')
  await summary.click()
  await page.getByRole('link', { name: 'Tiếng Việt' }).click()
  await expect(page).toHaveURL('/vi/quote')
  await summary.click()
  await page.getByRole('link', { name: 'English' }).click()
  await expect(page).toHaveURL('/quote')
})
test('unknown urls are 404 in every language', async ({ request, page }) => {
  expect((await request.get('/nope')).status()).toBe(404)
  expect((await request.get('/vi/nope')).status()).toBe(404)
  expect((await request.get('/es/nope')).status()).toBe(404)
  await page.goto('/vi/nope')
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
})
