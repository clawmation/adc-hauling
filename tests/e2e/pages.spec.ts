import { expect, test } from '@playwright/test'

const paths = ['/', '/quote/sent', '/business', '/residential', '/privacy']
for (const base of paths) for (const lang of ['en', 'vi'] as const) {
  const url = lang === 'vi' ? (base === '/' ? '/vi' : `/vi${base}`) : base
  test(`${url} renders, has one h1, no sideways scroll at 320`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    const res = await page.goto(url); expect(res!.status()).toBe(200)
    await expect(page.locator('h1')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('body').innerText()).not.toMatch(/licensed|insured|[—–]/i)
  })
}
test('home photos reach the screen edges', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('/')
  const boxes = await page.locator('.door img').evaluateAll(els => els.map(e => e.getBoundingClientRect()))
  expect(Math.round(boxes[0].left)).toBe(0); expect(Math.round(boxes[1].right)).toBe(1440)
})
test('every Get a quote link goes to the quote page', async ({ page }) => {
  await page.goto('/vi'); for (const a of await page.getByRole('link', { name: /Nhận báo giá/ }).all())
    expect(await a.getAttribute('href')).toBe('/vi/quote')
})
test('the 404 is rendered on the server in both languages', async ({ request }) => {
  for (const [url, h1] of [['/nope', 'Page not found'], ['/vi/nope', 'Không tìm thấy trang']]) {
    const res = await request.get(url)
    expect(res.status()).toBe(404)
    expect(await res.text()).toContain(`<h1>${h1}</h1>`)
  }
})
test('the link to the current page is marked', async ({ page }) => {
  await page.goto('/residential')
  // the nav is hidden on phones, so find it by css rather than by role
  await expect(page.locator('nav a[href="/residential"]')).toHaveAttribute('aria-current', 'page')
  await page.goto('/privacy')
  await expect(page.locator('footer').getByRole('link', { name: 'Privacy' })).toHaveAttribute('aria-current', 'page')
})
