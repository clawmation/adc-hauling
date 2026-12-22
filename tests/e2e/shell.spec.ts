import { expect, test } from '@playwright/test'

for (const [path, lang, twin] of [
  ['/', 'en', '/vi'],
  ['/vi', 'vi', '/'],
] as const) {
  test(`shell ${path}`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator(`link[rel=alternate][hreflang=${lang === 'en' ? 'vi' : 'en'}]`)).toHaveCount(1)
    await expect(page.getByRole('link', { name: lang === 'en' ? 'Tiếng Việt' : 'English' })).toHaveAttribute('href', twin)
  })
}
test('unknown urls are 404 in both languages', async ({ request, page }) => {
  expect((await request.get('/nope')).status()).toBe(404)
  expect((await request.get('/vi/nope')).status()).toBe(404)
  await page.goto('/vi/nope')
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
})
