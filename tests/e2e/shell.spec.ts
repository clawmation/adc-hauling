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
test('unknown urls are 404 in both languages', async ({ request, page }) => {
  expect((await request.get('/nope')).status()).toBe(404)
  expect((await request.get('/vi/nope')).status()).toBe(404)
  await page.goto('/vi/nope')
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
})
