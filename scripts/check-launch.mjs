// Launch gate, run by `npm run build` (the prebuild script). On a Vercel production deploy it
// fails while a production setting is missing or wrong, and warns while src/config/site.ts still
// holds a placeholder. It prints variable names and reasons only, never a value. In every other
// environment it does nothing.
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
  if (/\[Service area to be confirmed\]|\[Zona de servicio por confirmar\]|\[Khu vực phục vụ sẽ được xác nhận\]/.test(text)) found.push('the bracketed service area text')
  if (/\bdoNotTake:\s*null\b/.test(text)) found.push('the list of items not taken (doNotTake is null)')
  return found
}

/** Settings the live site cannot work without. */
const REQUIRED = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'CRON_SECRET',
  'IP_HASH_SALT',
]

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

  // Optional: without it the site uses the production domain Vercel reports (src/lib/site-url.ts).
  const siteUrl = value('NEXT_PUBLIC_SITE_URL')
  const url = URL.canParse(siteUrl) ? new URL(siteUrl) : null
  if (!siteUrl) {
    if (!value('VERCEL_PROJECT_PRODUCTION_URL'))
      problems.push('NEXT_PUBLIC_SITE_URL: missing or empty, and Vercel gave no address to use instead')
  } else if (url?.protocol !== 'https:') problems.push('NEXT_PUBLIC_SITE_URL: not an https:// address')
  else if (LOCAL_HOSTS.has(url.hostname)) problems.push('NEXT_PUBLIC_SITE_URL: points at this computer (localhost), not the live domain')

  // Compared untrimmed, as the site itself reads it.
  if (!env.EMAIL_TRANSPORT) return problems
  if (env.EMAIL_TRANSPORT !== 'resend') return [...problems, 'EMAIL_TRANSPORT: must be exactly resend, or left out while email is off']

  if (!value('RESEND_API_KEY')) problems.push('RESEND_API_KEY: missing or empty')
  for (const name of ['EMAIL_FROM', 'OWNER_EMAIL']) {
    if (!value(name)) problems.push(`${name}: missing or empty`)
    else if (EXAMPLE_DOMAIN.test(value(name))) problems.push(`${name}: uses example.com`)
  }
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.env.VERCEL_ENV === 'production') {
  const placeholders = findPlaceholders(readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8'))
  const settings = findSettingProblems(process.env)
  const list = (items) => items.map((f) => `  - ${f}`).join('\n')
  if (settings.length > 0) {
    console.error(
      'Launch check failed.\n' +
        `Production environment variables to fix (Vercel, Settings, Environment Variables, Production):\n${list(settings)}\n` +
        'Fix them, then redeploy.\n' +
        'See docs/runbook.md.',
    )
    process.exit(1)
  }
  if (placeholders.length > 0)
    console.warn(
      `The live site shows placeholder details from src/config/site.ts:\n${list(placeholders)}\n` +
        'Fill in the real ones before customers use the site.',
    )
  if (!process.env.EMAIL_TRANSPORT)
    console.warn('Email is off: quote requests are saved in Supabase, and nobody is emailed. Check quote_requests every day. See docs/runbook.md.')
  else {
    console.warn(
      'Email is on. Failed emails are retried only while the Supabase timer can reach the site: run ' +
        '`select * from public.notify_timer_status();` in Supabase and check that last_status is 200. See docs/runbook.md.',
    )
    if (!process.env.HEARTBEAT_URL?.trim())
      console.warn('HEARTBEAT_URL is not set: nothing alerts the owner when an email fails for good. See docs/runbook.md.')
  }
}
