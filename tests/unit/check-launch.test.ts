import { findPlaceholders, findSettingProblems } from '../../scripts/check-launch.mjs'

const real = `export const site = {
  phone: { display: '(213) 555-0148', tel: '+12135550148' },
  email: 'quotes@adchauling.com',
  serviceArea: { en: 'Orange County, CA', vi: 'Quận Cam, CA' },
  doNotTake: { en: ['Paint'], vi: ['Sơn'] } as { en: string[]; vi: string[] } | null,
}`

test('real values pass', () => {
  expect(findPlaceholders(real)).toEqual([])
})

test('each placeholder is reported', () => {
  expect(findPlaceholders(real.replace('(213) 555-0148', '(555) 555-0100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('+12135550148', '+15555550100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('quotes@adchauling.com', 'quotes@example.com'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Orange County, CA', '[Service area to be confirmed]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Quận Cam, CA', '[Khu vực phục vụ sẽ được xác nhận]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace(`{ en: ['Paint'], vi: ['Sơn'] }`, 'null'))).toEqual([
    'the list of items not taken (doNotTake is null)',
  ])
})

// Values shaped like real ones; none is a real key.
const good = {
  VERCEL_ENV: 'production',
  NEXT_PUBLIC_SITE_URL: 'https://adchauling.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_unit',
  SUPABASE_SECRET_KEY: 'sb_secret_unit',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: '0x4AAAAAAAunitSiteKey',
  TURNSTILE_SECRET_KEY: '0x4AAAAAAAunitSecretKey',
  EMAIL_TRANSPORT: 'resend',
  RESEND_API_KEY: 're_unit',
  EMAIL_FROM: 'ADC Hauling <quotes@adchauling.com>',
  OWNER_EMAIL: 'owner@gmail.com',
  CRON_SECRET: 'unit-cron-secret',
  IP_HASH_SALT: 'unit-salt',
  HEARTBEAT_URL: 'https://hc-ping.com/unit',
}
const check = (over: Record<string, string | undefined>) => findSettingProblems({ ...good, ...over })

test('a production deploy with every setting right passes', () => {
  expect(findSettingProblems(good)).toEqual([])
})

test('outside production the settings are not checked at all', () => {
  for (const VERCEL_ENV of [undefined, '', 'preview', 'development'])
    expect(findSettingProblems({ VERCEL_ENV, EMAIL_TRANSPORT: 'outbox', NEXT_PUBLIC_SITE_URL: 'http://localhost:3100' })).toEqual([])
})

test('each required setting that is missing or blank is named', () => {
  for (const name of [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_SECRET_KEY',
    'NEXT_PUBLIC_TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
    'RESEND_API_KEY',
    'CRON_SECRET',
    'IP_HASH_SALT',
    'HEARTBEAT_URL',
  ]) {
    expect(check({ [name]: undefined })).toEqual([`${name}: missing or empty`])
    expect(check({ [name]: '  ' })).toEqual([`${name}: missing or empty`])
  }
})

test('the site URL must be the live https address', () => {
  expect(check({ NEXT_PUBLIC_SITE_URL: undefined })).toEqual(['NEXT_PUBLIC_SITE_URL: missing or empty'])
  expect(check({ NEXT_PUBLIC_SITE_URL: 'http://adchauling.com' })).toEqual(['NEXT_PUBLIC_SITE_URL: not an https:// address'])
  expect(check({ NEXT_PUBLIC_SITE_URL: 'adchauling.com' })).toEqual(['NEXT_PUBLIC_SITE_URL: not an https:// address'])
  for (const local of ['https://localhost:3100', 'https://127.0.0.1', 'https://[::1]:3000'])
    expect(check({ NEXT_PUBLIC_SITE_URL: local })).toEqual([
      'NEXT_PUBLIC_SITE_URL: points at this computer (localhost), not the live domain',
    ])
})

test('email must go through Resend', () => {
  for (const EMAIL_TRANSPORT of [undefined, 'outbox', 'Resend'])
    expect(check({ EMAIL_TRANSPORT })).toEqual(['EMAIL_TRANSPORT: must be resend'])
})

test("Cloudflare's test keys are refused for both Turnstile settings", () => {
  for (const key of ['1x00000000000000000000AA', '2x00000000000000000000AB', '1x00000000000000000000BB', '2x00000000000000000000BB', '3x00000000000000000000FF'])
    expect(check({ NEXT_PUBLIC_TURNSTILE_SITE_KEY: key })).toEqual([
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY: one of Cloudflare's test keys, not the real widget's key",
    ])
  for (const key of ['1x0000000000000000000000000000000AA', '2x0000000000000000000000000000000AA', '3x0000000000000000000000000000000AA'])
    expect(check({ TURNSTILE_SECRET_KEY: key })).toEqual([
      "TURNSTILE_SECRET_KEY: one of Cloudflare's test keys, not the real widget's key",
    ])
})

test('the local test defaults are all refused', () => {
  // the same values scripts/with-local-env.mjs fills in
  const local = {
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3100',
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    EMAIL_TRANSPORT: 'outbox',
    EMAIL_FROM: 'ADC Hauling <quotes@example.com>',
    OWNER_EMAIL: 'owner@example.com',
  }
  expect(check(local).map((p) => p.split(':')[0]).sort()).toEqual(Object.keys(local).sort())
})

test('the sender and the owner inbox must be real addresses', () => {
  for (const name of ['EMAIL_FROM', 'OWNER_EMAIL']) {
    expect(check({ [name]: undefined })).toEqual([`${name}: missing or empty`])
    expect(check({ [name]: 'ADC Hauling <quotes@example.com>' })).toEqual([`${name}: uses example.com`])
    expect(check({ [name]: 'owner@mail.example.com' })).toEqual([`${name}: uses example.com`])
  }
  expect(check({ OWNER_EMAIL: 'owner@example.company.com' })).toEqual([])
})

test('a report names the settings only, never their values', () => {
  const secret = 'sb_secret_do_not_print'
  const problems = check({ SUPABASE_SECRET_KEY: secret, NEXT_PUBLIC_SITE_URL: 'http://staging.adchauling.com', OWNER_EMAIL: 'lan@example.com' })
  expect(problems).toHaveLength(2)
  for (const p of problems) {
    expect(p).not.toContain('staging.adchauling.com')
    expect(p).not.toContain('lan@')
  }
  expect(JSON.stringify(problems)).not.toContain(secret)
})
