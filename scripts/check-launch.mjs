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
  'CRON_SECRET',
  'IP_HASH_SALT',
]

/** Also needed once email is on (EMAIL_TRANSPORT=resend). */
const REQUIRED_FOR_EMAIL = ['RESEND_API_KEY', 'HEARTBEAT_URL']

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

  for (const name of REQUIRED_FOR_EMAIL) if (!value(name)) problems.push(`${name}: missing or empty`)
  for (const name of ['EMAIL_FROM', 'OWNER_EMAIL']) {
    if (!value(name)) problems.push(`${name}: missing or empty`)
    else if (EXAMPLE_DOMAIN.test(value(name))) problems.push(`${name}: uses example.com`)
  }
  return problems
}

/**
 * What is wrong between email and its retry job in vercel.json on a production deploy, or null.
 * Email without the job would never retry or report a failed send. The job without email means
 * email was turned off by accident, and nobody would hear about new requests.
 * @param {Record<string, string | undefined>} env
 * @param {{ crons?: { path: string }[] }} vercel
 * @returns {string | null}
 */
export function findRetryJobProblem(env, vercel) {
  if (env.VERCEL_ENV !== 'production') return null
  const hasJob = Boolean(vercel.crons?.some((c) => c.path === '/api/cron/notify'))
  if (env.EMAIL_TRANSPORT === 'resend' && !hasJob)
    return 'Email is on, but vercel.json has no /api/cron/notify job to retry failed sends. Add it, commit, and deploy again.'
  if (!env.EMAIL_TRANSPORT && hasJob)
    return 'vercel.json has the /api/cron/notify job, but EMAIL_TRANSPORT is not set, so nobody would be emailed. Set it to resend, or remove the job to keep email off.'
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.env.VERCEL_ENV === 'production') {
  const placeholders = findPlaceholders(readFileSync(new URL('../src/config/site.ts', import.meta.url), 'utf8'))
  const settings = findSettingProblems(process.env)
  const retryJob = findRetryJobProblem(process.env, JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')))
  if (placeholders.length > 0 || settings.length > 0 || retryJob) {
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
        (retryJob ? `${retryJob}\n` : '') +
        'See docs/runbook.md.',
    )
    process.exit(1)
  }
  if (!process.env.EMAIL_TRANSPORT)
    console.warn('Email is off: quote requests are saved in Supabase, and nobody is emailed. Check quote_requests every day. See docs/runbook.md.')
}
