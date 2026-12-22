import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { clientIp, hashIp } from '../crypto'
import { requireEnv } from '../env'
import { hitRateLimit } from '../quotes-repo'
import { createSession, userForLogin, type AppUser } from './sessions'

const LOGINS_PER_HOUR = 20

/** The Supabase login id for a right email and password, or null for a wrong one. Throws when Supabase can't answer. */
export type CheckPassword = (email: string, password: string) => Promise<string | null>

export const checkPassword: CheckPassword = async (email, password) => {
  // A client of its own, with the publishable key: signing in changes the key a client sends, so
  // this must never be the service client.
  const client = createClient(requireEnv('NEXT_PUBLIC_SUPABASE_URL'), requireEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    if (error.code === 'invalid_credentials') return null
    throw new Error(`sign in: ${error.code ?? error.name}`)
  }
  // Only the check was needed; the app keeps its own session.
  await client.auth.signOut({ scope: 'local' })
  return data.user.id
}

/**
 * Counts a login try; false once this address has made too many this hour. Counted apart from
 * quote requests, which use the plain hash, and only by address: a limit per email would let
 * anyone lock the owner out.
 */
export function hitLoginLimit(db: SupabaseClient, headers: Headers, ipSalt: string, now: Date): Promise<boolean> {
  return hitRateLimit(db, hashIp(`login:${clientIp(headers)}`, ipSalt), now, LOGINS_PER_HOUR)
}

const loginSchema = z.object({ email: z.string().trim().toLowerCase().min(1).max(320), password: z.string().min(1).max(200) })

export type LoginError = 'wrong' | 'limited' | 'down'
/** What the login form gets back. */
export type LoginState = { error: LoginError | null; email: string }
export type LoginResult = { ok: true; user: AppUser; token: string; expiresAt: Date } | { ok: false; error: LoginError }

/**
 * Signs in with an email and password. The answer is `wrong` alike for an unknown email, a wrong
 * password and a login without the role asked for, so it never says which emails exist.
 */
export async function login(
  input: { email: unknown; password: unknown },
  allowed: (user: AppUser) => boolean,
  deps: { db: SupabaseClient; now: () => Date; ipSalt: string; headers: Headers; checkPassword: CheckPassword },
): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'wrong' }
  try {
    if (!(await hitLoginLimit(deps.db, deps.headers, deps.ipSalt, deps.now()))) return { ok: false, error: 'limited' }
    const authUserId = await deps.checkPassword(parsed.data.email, parsed.data.password)
    const user = authUserId ? await userForLogin(deps.db, authUserId) : null
    if (!user || !allowed(user)) return { ok: false, error: 'wrong' }
    return { ok: true, user, ...(await createSession(deps.db, user.id, deps.now())) }
  } catch (e) {
    console.error('login failed', e instanceof Error ? e.message : typeof e)
    return { ok: false, error: 'down' }
  }
}
