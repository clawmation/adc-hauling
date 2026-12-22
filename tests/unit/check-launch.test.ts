import { findPlaceholders, findSettingProblems, findRetryJobProblem } from '../../scripts/check-launch.mjs'

const real = `export const site = {
  phone: { display: '(213) 555-0148', tel: '+12135550148' },
  email: 'quotes@adchauling.com',
  serviceArea: { en: 'Orange County, CA', es: 'Condado de Orange, CA', vi: 'Quận Cam, CA' },
  doNotTake: { en: ['Paint'], es: ['Pintura'], vi: ['Sơn'] } as { en: string[]; es: string[]; vi: string[] } | null,
}`

test('real values pass', () => {
  expect(findPlaceholders(real)).toEqual([])
})

test('each placeholder is reported', () => {
  expect(findPlaceholders(real.replace('(213) 555-0148', '(555) 555-0100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('+12135550148', '+15555550100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('quotes@adchauling.com', 'quotes@example.com'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Orange County, CA', '[Service area to be confirmed]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Condado de Orange, CA', '[Zona de servicio por confirmar]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Quận Cam, CA', '[Khu vực phục vụ sẽ được xác nhận]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace(`{ en: ['Paint'], es: ['Pintura'], vi: ['Sơn'] }`, 'null'))).toEqual([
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
    'RESEND_API_KEY',
    'CRON_SECRET',
    'IP_HASH_SALT',
    'HEARTBEAT_URL',
  ]) {
    expect(check({ [name]: undefined })).toEqual([`${name}: missing or empty`])
    expect(check({ [name]: '  ' })).toEqual([`${name}: missing or empty`])
  }
})

test('the site URL may be left to Vercel, but one set by hand must be the live https address', () => {
  expect(check({ NEXT_PUBLIC_SITE_URL: undefined, VERCEL_PROJECT_PRODUCTION_URL: 'adc-hauling.vercel.app' })).toEqual([])
  expect(check({ NEXT_PUBLIC_SITE_URL: undefined })).toEqual([
    'NEXT_PUBLIC_SITE_URL: missing or empty, and Vercel gave no address to use instead',
  ])
  expect(check({ NEXT_PUBLIC_SITE_URL: 'http://adchauling.com' })).toEqual(['NEXT_PUBLIC_SITE_URL: not an https:// address'])
  expect(check({ NEXT_PUBLIC_SITE_URL: 'adchauling.com' })).toEqual(['NEXT_PUBLIC_SITE_URL: not an https:// address'])
  for (const local of ['https://localhost:3100', 'https://127.0.0.1', 'https://[::1]:3000'])
    expect(check({ NEXT_PUBLIC_SITE_URL: local })).toEqual([
      'NEXT_PUBLIC_SITE_URL: points at this computer (localhost), not the live domain',
    ])
})

test('email may be off, but any other value than exactly resend is refused', () => {
  const off = { EMAIL_TRANSPORT: undefined, RESEND_API_KEY: undefined, EMAIL_FROM: undefined, OWNER_EMAIL: undefined, HEARTBEAT_URL: undefined }
  expect(check(off)).toEqual([])
  expect(check({ ...off, EMAIL_TRANSPORT: '' })).toEqual([])
  for (const EMAIL_TRANSPORT of ['outbox', 'Resend', 'resend '])
    expect(check({ EMAIL_TRANSPORT })).toEqual(['EMAIL_TRANSPORT: must be exactly resend, or left out while email is off'])
})

test('email and its retry job must be on or off together', () => {
  const cleanupOnly = { crons: [{ path: '/api/cron/cleanup' }] }
  const both = { crons: [...cleanupOnly.crons, { path: '/api/cron/notify' }] }
  const off = { ...good, EMAIL_TRANSPORT: undefined }
  expect(findRetryJobProblem(good, both)).toBeNull()
  expect(findRetryJobProblem(off, cleanupOnly)).toBeNull()
  expect(findRetryJobProblem(good, cleanupOnly)).toMatch(/^Email is on, but vercel.json has no/)
  expect(findRetryJobProblem(off, both)).toMatch(/EMAIL_TRANSPORT is not set/)
  expect(findRetryJobProblem({ ...good, VERCEL_ENV: 'preview' }, cleanupOnly)).toBeNull()
})

test('the local test defaults are all refused', () => {
  // the same values scripts/with-local-env.mjs fills in
  const local = {
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3100',
    EMAIL_TRANSPORT: 'outbox',
    EMAIL_FROM: 'ADC Hauling <quotes@example.com>',
    OWNER_EMAIL: 'owner@example.com',
  }
  const named = (over: Record<string, string>) => check(over).map((p) => p.split(':')[0]).sort()
  expect(named(local)).toEqual(['EMAIL_TRANSPORT', 'NEXT_PUBLIC_SITE_URL'])
  expect(named({ ...local, EMAIL_TRANSPORT: 'resend' })).toEqual(['EMAIL_FROM', 'NEXT_PUBLIC_SITE_URL', 'OWNER_EMAIL'])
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
