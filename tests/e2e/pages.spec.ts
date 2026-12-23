import { expect, test } from '@playwright/test'
import { site } from '@/config/site'
import { overflowing } from './overflow'

const paths = ['/', '/quote', '/quote/sent', '/quote/sent?for=business', '/business', '/residential', '/privacy']
for (const base of paths) for (const lang of ['en', 'es', 'vi'] as const) {
  const url = lang === 'en' ? base : base === '/' ? `/${lang}` : `/${lang}${base}`
  test(`${url} renders, has one h1, no sideways scroll at 320`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    const res = await page.goto(url); expect(res!.status()).toBe(200)
    await expect(page.locator('h1')).toHaveCount(1)
    expect(await overflowing(page)).toEqual([])
    expect(await page.locator('body').innerText()).not.toMatch(/licensed|insured|[—–]/i)
  })
}
test('home photos line up with the page on computers and reach the screen edges on phones', async ({ page }) => {
  const edges = () => page.locator('.door img').evaluateAll(els => els.map(e => {
    const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]
  }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('/')
  // the page's 1280px column with its 32px side padding, split 7 to 5 around a 40px gap
  expect(await edges()).toEqual([[112, 798], [642, 1328]])
  // on a large screen each photo reaches 120px past that column, on its outer side only
  await page.setViewportSize({ width: 1920, height: 1080 })
  expect(await edges()).toEqual([[232, 1038], [882, 1688]])
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await edges()).toEqual([[0, 390], [0, 390]])
})
test('home rows are fully shown and in place at the bottom of the page', async ({ page }) => {
  for (const [width, height] of [[1366, 640], [1440, 900], [2560, 1440], [390, 844]]) {
    await page.setViewportSize({ width, height }); await page.goto('/')
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => page.locator('.door img, .door-body').evaluateAll(els => els.map(e => {
      const c = getComputedStyle(e); return `${c.opacity} ${c.translate.replace('none', '0px')}`
    }))).toEqual(Array(4).fill('1 0px'))
  }
})
test('every Get a quote link goes to the quote page', async ({ page }) => {
  await page.goto('/vi'); for (const a of await page.getByRole('link', { name: /Nhận báo giá/ }).all())
    expect(await a.getAttribute('href')).toBe('/vi/quote')
})
test('the 404 is rendered on the server in both languages', async ({ request }) => {
  for (const [url, h1] of [['/nope', 'Page not found'], ['/es/nope', 'Página no encontrada'], ['/vi/nope', 'Không\u00a0tìm\u00a0thấy\u00a0trang']]) {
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
test('the overflow check catches an element past the right edge', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 }); await page.goto('/')
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'wide'; d.style.width = '400px'; d.style.height = '10px'; document.body.append(d) })
  expect(await overflowing(page)).toContain('div#wide right=400')
})

test('the email is shown with the phone on every page', async ({ page }) => {
  for (const lang of ['', '/es', '/vi']) for (const path of ['', '/quote', '/quote/sent', '/business', '/residential', '/privacy']) {
    await page.goto(lang + path || '/')
    const email = page.locator(`a[href="mailto:${site.email}"]`)
    await expect(page.locator('footer').locator(email), `${lang + path || '/'} footer`).toHaveCount(1)
    // and once in the page itself, where it names the phone
    await expect(email, `${lang + path || '/'} in all`).toHaveCount(path === '/residential' ? 1 : 2)
  }
})
test('both service pages list what is not taken and what to ask about first', async ({ page }) => {
  for (const [lang, base] of [['en', ''], ['es', '/es'], ['vi', '/vi']] as const) for (const path of ['/residential', '/business']) {
    await page.goto(base + path)
    const lists = page.locator('section[aria-labelledby="not-taken"] ul')
    await expect(lists.nth(0).locator('li')).toHaveText(site.doNotTake[lang])
    await expect(lists.nth(1).locator('li')).toHaveText(site.askFirst[lang])
  }
})
