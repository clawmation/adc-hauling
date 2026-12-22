import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Locale } from '@/i18n/locales'
import { hashToken, newSubmitToken } from '../crypto'
import { isUuid } from './ids'
import { createSession, type AppUser } from './sessions'

export const LINK_DAYS = 7
export const MIN_PASSWORD = 10
/** Supabase hashes only the first 72 bytes of a password. */
const MAX_PASSWORD_BYTES = 72

export type LinkResult = { ok: true; token: string; email: string; locale: Locale } | { ok: false; error: 'no_email' | 'taken' | 'off' | 'gone' }

/**
 * A one-time link for a company's login, to pick a first password or a new one. Making one ends
 * the company's earlier links. Until a password is picked the login uses the company's current
 * email; after that it keeps its own, whatever the contact email becomes.
 */
export async function createLoginLink(db: SupabaseClient, demo: boolean, companyId: string, now: Date): Promise<LinkResult> {
  if (!isUuid(companyId)) return { ok: false, error: 'gone' }
  const { data: company } = await db
    .from('companies')
    .select('id, email, active, locale, app_users(id, email, auth_user_id, role)')
    .eq('id', companyId)
    .eq('is_demo', demo)
    .maybeSingle()
    .throwOnError()
  if (!company) return { ok: false, error: 'gone' }
  if (!company.active) return { ok: false, error: 'off' }

  const existing = company.app_users.find((u) => u.role === 'customer')
  let userId = existing?.id as string | undefined
  let email = existing?.email as string | null | undefined
  if (!existing?.auth_user_id) {
    email = company.email?.trim().toLowerCase()
    if (!email) return { ok: false, error: 'no_email' }
    const row = { role: 'customer', company_id: companyId, is_demo: demo, email }
    const query = existing ? db.from('app_users').update({ email }).eq('id', existing.id) : db.from('app_users').insert(row)
    const { data, error } = await query.select('id').single()
    if (error?.code === '23505') return { ok: false, error: 'taken' }
    if (error) throw error
    userId = data.id
  }

  const { token, hash } = newSubmitToken()
  await db.from('login_links').delete().eq('user_id', userId!).throwOnError()
  await db
    .from('login_links')
    .insert({ token_hash: hash, user_id: userId, expires_at: new Date(now.getTime() + LINK_DAYS * 86_400_000).toISOString() })
    .throwOnError()
  return { ok: true, token, email: email!, locale: company.locale }
}

/** Saves the password in Supabase and returns the login's id there. `weak` when Supabase refuses the password. */
export type SavePassword = (login: { email: string; authUserId: string | null }, password: string) => Promise<string | 'weak'>

export function savePasswordWith(db: SupabaseClient): SavePassword {
  const findByEmail = async (email: string): Promise<string | null> => {
    for (let page = 1; ; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
      if (error) throw error
      const user = data.users.find((u) => u.email === email)
      if (user || data.users.length < 1000) return user?.id ?? null
    }
  }
  return async ({ email, authUserId }, password) => {
    let id = authUserId
    if (!id) {
      const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
      if (data.user) return data.user.id
      if (error?.code === 'weak_password') return 'weak'
      if (error?.code !== 'email_exists') throw error
      // Left by an earlier try that stopped halfway. The owner sent the link for this email, so its holder may set the password.
      id = await findByEmail(email)
      if (!id) throw error
      // But never the password of a login that already belongs to someone here, such as the owner.
      const { data: linked } = await db.from('app_users').select('id').eq('auth_user_id', id).maybeSingle().throwOnError()
      if (linked) throw new Error('this email already belongs to another login')
    }
    const { error } = await db.auth.admin.updateUserById(id, { password })
    if (error?.code === 'weak_password') return 'weak'
    if (error) throw error
    return id
  }
}

export type AcceptResult = { ok: true; token: string; expiresAt: Date; role: AppUser['role'] } | { ok: false; error: 'link' | 'short' | 'weak' }

/** Uses a link: saves the password, logs out every other browser and signs this one in. The link then stops working. */
export async function acceptLoginLink(
  db: SupabaseClient,
  token: string,
  password: string,
  now: Date,
  savePassword: SavePassword,
): Promise<AcceptResult> {
  const { data } = await db
    .from('login_links')
    .select('app_users(id, role, is_demo, email, auth_user_id, companies(active))')
    .eq('token_hash', hashToken(token))
    .gt('expires_at', now.toISOString())
    .maybeSingle()
    .throwOnError()
  const user = data?.app_users as unknown as
    | {
        id: string
        role: AppUser['role']
        is_demo: boolean
        email: string | null
        auth_user_id: string | null
        companies: { active: boolean } | null
      }
    | undefined
  // A business needs its company turned on. The real owner's password is never set by a link, only the demo owner's.
  const allowed = user?.role === 'customer' ? user.companies?.active : user?.is_demo
  if (!user?.email || !allowed) return { ok: false, error: 'link' }
  if (password.length < MIN_PASSWORD) return { ok: false, error: 'short' }
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) return { ok: false, error: 'weak' }

  const authUserId = await savePassword({ email: user.email, authUserId: user.auth_user_id }, password)
  if (authUserId === 'weak') return { ok: false, error: 'weak' }
  await db.from('app_users').update({ auth_user_id: authUserId }).eq('id', user.id).throwOnError()
  await db.from('login_links').delete().eq('user_id', user.id).throwOnError()
  await db.from('app_sessions').delete().eq('user_id', user.id).throwOnError()
  return { ok: true, role: user.role, ...(await createSession(db, user.id, now)) }
}
