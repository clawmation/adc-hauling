// Launch gate, run by `npm run build` (the prebuild script). On a Vercel production deploy
// it fails while src/config/site.ts still holds a placeholder, so a live site never shows a
// fake phone number or email. In every other environment it does nothing.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The placeholders still present in the text of src/config/site.ts.
 * @param {string} text
 * @returns {string[]}
 */
export function findPlaceholders(text) {
  const found = []
  if (/555\) ?555-0100|\+15555550100/.test(text)) found.push('phone number (555) 555-0100')
  if (/@example\.com/.test(text)) found.push('an example.com email address')
  if (/\[Service area to be confirmed\]|\[Khu vực phục vụ sẽ được xác nhận\]/.test(text)) found.push('the bracketed service area text')
  return found
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.env.VERCEL_ENV === 'production') {
  const found = findPlaceholders(readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8'))
  if (found.length > 0) {
    console.error(
      `Launch check failed: src/config/site.ts still has placeholder values:\n${found.map((f) => `  - ${f}`).join('\n')}\n` +
        'Fill in the real phone, email and service area, commit, and deploy again. See docs/runbook.md.',
    )
    process.exit(1)
  }
}
