import { afterEach, expect, test, vi } from 'vitest'
import { getDeps } from '@/lib/server/deps'

const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SECRET_KEY: 'unit-test-secret',
  TURNSTILE_SECRET_KEY: 'unit-turnstile-secret',
  IP_HASH_SALT: 'unit-salt',
  OWNER_EMAIL: 'owner@example.com',
  EMAIL_FROM: 'ADC Hauling <quotes@example.com>',
  HEARTBEAT_URL: '',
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
  })
  expect(deps.now()).toBeInstanceOf(Date)
})

test('an empty HEARTBEAT_URL turns pings off', () => {
  stubEnv()
  expect(getDeps().heartbeatUrl).toBeNull()
})

test('getDeps refuses to start without a required setting, naming it but not a value', () => {
  stubEnv({ TURNSTILE_SECRET_KEY: '' })
  expect(() => getDeps()).toThrow('Missing environment variable TURNSTILE_SECRET_KEY')
})

test('Turnstile is checked with TURNSTILE_SECRET_KEY', async () => {
  stubEnv()
  const bodies: string[] = []
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    bodies.push(String(init?.body))
    return Response.json({ success: true })
  })
  expect(await getDeps().verifyTurnstile('tok', '203.0.113.9')).toBe(true)
  expect(new URLSearchParams(bodies[0]).get('secret')).toBe('unit-turnstile-secret')
})

test('the email sender reports that it is not set up yet', async () => {
  stubEnv()
  const result = await getDeps().email.send({
    to: 'owner@example.com',
    from: 'ADC Hauling <quotes@example.com>',
    subject: 's',
    html: '<p>h</p>',
    text: 't',
    idempotencyKey: 'k',
  })
  expect(result).toEqual({ ok: false, error: 'email sender not set up yet' })
})
