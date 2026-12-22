import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hashToken, newSubmitToken } from '../crypto'

/** The signed-in person. `isDemo` decides which rows they see: demo rows only, or real rows only. */
export type AppUser = {
  id: string
  role: 'owner' | 'customer'
  companyId: string | null
  isDemo: boolean
}

/** A business login. An owner is never one, even with a company set. */
export const isCustomer = (user: AppUser | null): user is AppUser & { companyId: string } =>
  user?.role === 'customer' && user.companyId !== null

export const SESSION_DAYS = 30

type UserRow = {
  id: string
  role: AppUser['role']
  company_id: string | null
  is_demo: boolean
  companies: { active: boolean } | null
}
const USER_COLUMNS = 'id, role, company_id, is_demo, companies(active)'

/** The user, or null for a customer whose company was turned off. */
function toUser(row: UserRow | null): AppUser | null {
  if (!row || (row.role === 'customer' && !row.companies?.active)) return null
  return { id: row.id, role: row.role, companyId: row.company_id, isDemo: row.is_demo }
}

/** The app user behind a Supabase login, or null when that login has no access here. */
export async function userForLogin(db: SupabaseClient, authUserId: string): Promise<AppUser | null> {
  const { data } = await db.from('app_users').select(USER_COLUMNS).eq('auth_user_id', authUserId).maybeSingle().throwOnError()
  return toUser(data as unknown as UserRow | null)
}

/** Starts a session and returns the token for the cookie; only its hash is stored. Clears the user's expired ones. */
export async function createSession(db: SupabaseClient, userId: string, now: Date): Promise<{ token: string; expiresAt: Date }> {
  await db.from('app_sessions').delete().eq('user_id', userId).lte('expires_at', now.toISOString()).throwOnError()
  const { token, hash } = newSubmitToken()
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000)
  await db.from('app_sessions').insert({ token_hash: hash, user_id: userId, expires_at: expiresAt.toISOString() }).throwOnError()
  return { token, expiresAt }
}

/** The user signed in with this cookie token, or null when it is unknown, expired or logged out. */
export async function userForSession(db: SupabaseClient, token: string, now: Date): Promise<AppUser | null> {
  const { data } = await db
    .from('app_sessions')
    .select(`app_users(${USER_COLUMNS})`)
    .eq('token_hash', hashToken(token))
    .gt('expires_at', now.toISOString())
    .maybeSingle()
    .throwOnError()
  return toUser((data?.app_users ?? null) as unknown as UserRow | null)
}

export async function deleteSession(db: SupabaseClient, token: string): Promise<void> {
  await db.from('app_sessions').delete().eq('token_hash', hashToken(token)).throwOnError()
}
