import { afterEach, expect, test, vi } from 'vitest'
import { getDeps } from '@/lib/server/deps'

const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SECRET_KEY: 'unit-test-secret',
  IP_HASH_SALT: 'unit-salt',
  OWNER_EMAIL: 'owner@example.com',
  EMAIL_FROM: 'ADC Hauling <quotes@example.com>',
  HEARTBEAT_URL: '',
  EMAIL_TRANSPORT: 'outbox',
  VERCEL_ENV: '',
  RESEND_API_KEY: '',
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const stubEnv = (over: Partial<typeof env> = {}) => {
  for (const [k, v] of Object.entries({ ...env, ...over })) vi.stubEnv(k, v)
}

test('getDeps reads its settings from the environment', () => {
  stubEnv({ HEARTBEAT_URL: 'https://hb.example.com/ping' })
  const deps = getDeps()
  expect(deps).toMatchObject({
    ipSalt: 'unit-salt',
    ownerEmail: 'owner@example.com',
    emailFrom: 'ADC Hauling <quotes@example.com>',
    heartbeatUrl: 'https://hb.example.com/ping',
    scope: { kind: 'live' },
  })
  expect(deps.now()).toBeInstanceOf(Date)
})

test('an empty HEARTBEAT_URL turns pings off', () => {
  stubEnv()
  expect(getDeps().heartbeatUrl).toBeNull()
})

test('getDeps refuses to start without a required setting, naming it but not a value', () => {
  stubEnv({ IP_HASH_SALT: '' })
  expect(() => getDeps()).toThrow('Missing environment variable IP_HASH_SALT')
})

test('in production, unset EMAIL_TRANSPORT turns email off and needs no email settings', () => {
  stubEnv({ VERCEL_ENV: 'production', EMAIL_TRANSPORT: '', OWNER_EMAIL: '', EMAIL_FROM: '' })
  expect(getDeps().email).toBeNull()
})

test('with email on, the owner inbox and the sender are required', () => {
  for (const name of ['OWNER_EMAIL', 'EMAIL_FROM'] as const) {
    stubEnv({ [name]: '' })
    expect(() => getDeps()).toThrow(`Missing environment variable ${name}`)
  }
})

test('getDeps refuses EMAIL_TRANSPORT=resend without RESEND_API_KEY, naming it', () => {
  stubEnv({ EMAIL_TRANSPORT: 'resend' })
  expect(() => getDeps()).toThrow('Missing environment variable RESEND_API_KEY')
})

test('getDeps sends email through Resend when EMAIL_TRANSPORT=resend', async () => {
  // A made-up key, a closed local port and a stubbed fetch: nothing reaches Resend.
  stubEnv({ EMAIL_TRANSPORT: 'resend', RESEND_API_KEY: 're_unit_test_not_a_key' })
  vi.stubEnv('RESEND_BASE_URL', 'http://127.0.0.1:9')
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => (urls.push(url), Response.json({ id: 'email-id' })))
  const result = await getDeps().email!.send({
    to: 'owner@example.com',
    from: 'ADC Hauling <quotes@example.com>',
    subject: 's',
    html: '<p>h</p>',
    text: 't',
    idempotencyKey: 'k',
  })
  expect(result).toEqual({ ok: true })
  expect(urls).toEqual(['http://127.0.0.1:9/emails'])
})
