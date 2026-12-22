import type { Page } from '@playwright/test'

/**
 * Elements drawn past the right edge of the screen, as "tag#id.class right=N".
 * html and body clip overflow-x, so scrollWidth never shows sideways overflow; this measures every
 * element instead. It skips zero-size and invisible elements, the skip link while it sits above the
 * screen, and whatever part of an element an ancestor inside body clips (the home photo bleed).
 */
export function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    for (const el of document.body.querySelectorAll('*')) {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === 'hidden') continue
      if (el.matches('.skip') && box.bottom <= 0) continue
      let right = box.right
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement)
        if (getComputedStyle(a).overflowX !== 'visible') right = Math.min(right, a.getBoundingClientRect().right)
      if (right > innerWidth + 1) {
        const name = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + [...el.classList].map((c) => `.${c}`).join('')
        found.push(`${name} right=${Math.round(right)}`)
      }
    }
    return found
  })
}
