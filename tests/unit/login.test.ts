import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AppUser } from '@/lib/server/accounts/sessions'

const sessions = vi.hoisted(() => ({ userForLogin: vi.fn(), createSession: vi.fn() }))
const repo = vi.hoisted(() => ({ hitRateLimit: vi.fn() }))
vi.mock('@/lib/server/accounts/sessions', () => sessions)
vi.mock('@/lib/server/quotes-repo', () => repo)
const { login } = await import('@/lib/server/accounts/login')

const owner: AppUser = { id: 'u1', role: 'owner', companyId: null, isDemo: false }
const session = { token: 't', expiresAt: new Date('2027-01-21T00:00:00Z') }
const isOwner = (u: AppUser) => u.role === 'owner'
const deps = {
  db: {} as SupabaseClient,
  now: () => new Date('2026-12-22T00:00:00Z'),
  ipSalt: 'salt',
  headers: new Headers({ 'x-forwarded-for': '198.51.100.7' }),
  checkPassword: vi.fn(),
}
const good = { email: ' Me@Example.com ', password: 'long enough' }

beforeEach(() => {
  vi.resetAllMocks()
  repo.hitRateLimit.mockResolvedValue(true)
  deps.checkPassword.mockResolvedValue('auth1')
  sessions.userForLogin.mockResolvedValue(owner)
  sessions.createSession.mockResolvedValue(session)
})

test('a right password starts a session', async () => {
  expect(await login(good, isOwner, deps)).toEqual({ ok: true, user: owner, ...session })
  expect(deps.checkPassword).toHaveBeenCalledWith('me@example.com', 'long enough')
  expect(sessions.userForLogin).toHaveBeenCalledWith(deps.db, 'auth1')
})
test('a wrong password, a login without access and the wrong role all look the same', async () => {
  const wrong = { ok: false, error: 'wrong' }
  deps.checkPassword.mockResolvedValueOnce(null)
  expect(await login(good, isOwner, deps)).toEqual(wrong)
  sessions.userForLogin.mockResolvedValueOnce(null)
  expect(await login(good, isOwner, deps)).toEqual(wrong)
  sessions.userForLogin.mockResolvedValueOnce({ ...owner, role: 'customer', companyId: 'c' })
  expect(await login(good, isOwner, deps)).toEqual(wrong)
  for (const bad of [{ email: '', password: 'x' }, { email: 'a@b.co', password: null }, { email: 'a@b.co', password: 'x'.repeat(201) }])
    expect(await login(bad, isOwner, deps)).toEqual(wrong)
  expect(sessions.createSession).not.toHaveBeenCalled()
})
test('too many tries stop before the password is checked', async () => {
  repo.hitRateLimit.mockResolvedValue(false)
  expect(await login(good, isOwner, deps)).toEqual({ ok: false, error: 'limited' })
  expect(deps.checkPassword).not.toHaveBeenCalled()
})
test('an outage is not reported as a wrong password, and the log never holds the email or password', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  deps.checkPassword.mockRejectedValue(new Error('sign in: over_request_rate_limit'))
  expect(await login(good, isOwner, deps)).toEqual({ ok: false, error: 'down' })
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(/me@example|long enough/i)
  repo.hitRateLimit.mockRejectedValue(new Error('fetch failed'))
  expect(await login(good, isOwner, deps)).toEqual({ ok: false, error: 'down' })
  logged.mockRestore()
})
