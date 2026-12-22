// Launch gate, run by `npm run build` (the prebuild script). On a Vercel production deploy it
// fails while src/config/site.ts still holds a placeholder, so a live site never shows a fake
// phone number or email, and while a production setting is missing or still a local test value.
// It prints variable names and reasons only, never a value. In every other environment it does
// nothing.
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
  if (/\bdoNotTake:\s*null\b/.test(text)) found.push('the list of items not taken (doNotTake is null)')
  return found
}

/** Settings the live site cannot work without. */
const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
  'TURNSTILE_SECRET_KEY',
  'RESEND_API_KEY',
  'CRON_SECRET',
  'IP_HASH_SALT',
  'HEARTBEAT_URL',
]

/** Cloudflare's published Turnstile test keys (developers.cloudflare.com/turnstile/troubleshooting/testing/). */
const TURNSTILE_TEST_KEYS = new Set([
  '1x00000000000000000000AA',
  '2x00000000000000000000AB',
  '1x00000000000000000000BB',
  '2x00000000000000000000BB',
  '3x00000000000000000000FF',
  '1x0000000000000000000000000000000AA',
  '2x0000000000000000000000000000000AA',
  '3x0000000000000000000000000000000AA',
])

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const EXAMPLE_DOMAIN = /@([\w-]+\.)*example\.com\b/i

/**
 * What is wrong with a production deploy's settings, as `NAME: reason` (never a value). Empty
 * unless `env.VERCEL_ENV` is `production`.
 * @param {Record<string, string | undefined>} env
 * @returns {string[]}
 */
export function findSettingProblems(env) {
  if (env.VERCEL_ENV !== 'production') return []
  const problems = []
  const value = (name) => (env[name] ?? '').trim()

  for (const name of REQUIRED) if (!value(name)) problems.push(`${name}: missing or empty`)

  const siteUrl = value('NEXT_PUBLIC_SITE_URL')
  const url = URL.canParse(siteUrl) ? new URL(siteUrl) : null
  if (!siteUrl) problems.push('NEXT_PUBLIC_SITE_URL: missing or empty')
  else if (url?.protocol !== 'https:') problems.push('NEXT_PUBLIC_SITE_URL: not an https:// address')
  else if (LOCAL_HOSTS.has(url.hostname)) problems.push('NEXT_PUBLIC_SITE_URL: points at this computer (localhost), not the live domain')

  if (value('EMAIL_TRANSPORT') !== 'resend') problems.push('EMAIL_TRANSPORT: must be resend')

  for (const name of ['NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'])
    if (TURNSTILE_TEST_KEYS.has(value(name))) problems.push(`${name}: one of Cloudflare's test keys, not the real widget's key`)

  for (const name of ['EMAIL_FROM', 'OWNER_EMAIL']) {
    if (!value(name)) problems.push(`${name}: missing or empty`)
    else if (EXAMPLE_DOMAIN.test(value(name))) problems.push(`${name}: uses example.com`)
  }
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.env.VERCEL_ENV === 'production') {
  const placeholders = findPlaceholders(readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8'))
  const settings = findSettingProblems(process.env)
  if (placeholders.length > 0 || settings.length > 0) {
    const list = (items) => items.map((f) => `  - ${f}`).join('\n')
    console.error(
      'Launch check failed.\n' +
        (placeholders.length > 0
          ? `src/config/site.ts still has placeholder values:\n${list(placeholders)}\n` +
            'Fill in the real details in src/config/site.ts, commit, and deploy again.\n'
          : '') +
        (settings.length > 0
          ? `Production environment variables to fix (Vercel, Settings, Environment Variables, Production):\n${list(settings)}\n` +
            'Fix them, then redeploy.\n'
          : '') +
        'See docs/runbook.md.',
    )
    process.exit(1)
  }
}
