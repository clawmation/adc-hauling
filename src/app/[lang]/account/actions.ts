'use server'
import { refresh } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { defaultLocale, hasLocale, localePath, type Locale } from '@/i18n/locales'
import { endSession, requireCustomer, setSessionCookie } from '@/lib/server/accounts/current-user'
import { addSite, removeSite, updateCompany } from '@/lib/server/accounts/customer-repo'
import { checkPassword, hitLoginLimit, login, type LoginState } from '@/lib/server/accounts/login'
import { acceptLoginLink, savePasswordWith } from '@/lib/server/accounts/login-links'
import { isCustomer } from '@/lib/server/accounts/sessions'
import { requireEnv } from '@/lib/server/env'
import { createServiceClient } from '@/lib/server/supabase'
import { companyDetailsSchema, issuesToFieldErrors, siteSchema, type MessageKey } from '@/lib/validation/quote'

// Anyone can post to an action, so each one checks the session itself, and the company always
// comes from the session. The language only picks where to go next.
const known = (locale: string): Locale => (hasLocale(locale) ? locale : defaultLocale)

export async function customerLogin(locale: Locale, _: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get('email') ?? '')
  const result = await login({ email, password: form.get('password') }, isCustomer, {
    db: createServiceClient(),
    now: () => new Date(),
    ipSalt: requireEnv('IP_HASH_SALT'),
    headers: await headers(),
    checkPassword,
  })
  if (!result.ok) return { error: result.error, email }
  await setSessionCookie(result.token, result.expiresAt)
  redirect(localePath(known(locale), '/account'))
}

export async function customerLogout(locale: Locale): Promise<void> {
  await endSession()
  redirect(localePath(known(locale), '/account/login'))
}

export type PasswordError = 'link' | 'short' | 'weak' | 'limited' | 'down'

export async function pickPassword(locale: Locale, token: string, password: string): Promise<PasswordError> {
  if (typeof token !== 'string' || typeof password !== 'string') return 'link'
  const db = createServiceClient()
  let result: Awaited<ReturnType<typeof acceptLoginLink>>
  try {
    if (!(await hitLoginLimit(db, await headers(), requireEnv('IP_HASH_SALT'), new Date()))) return 'limited'
    result = await acceptLoginLink(db, token, password, new Date(), savePasswordWith(db))
  } catch (e) {
    console.error('picking a password failed', e instanceof Error ? e.message : typeof e)
    return 'down'
  }
  if (!result.ok) return result.error
  await setSessionCookie(result.token, result.expiresAt)
  redirect(result.role === 'owner' ? '/admin' : localePath(known(locale), '/account'))
}

export type FieldState = { saved: boolean; errors: Record<string, MessageKey> }

export async function saveDetails(locale: Locale, form: FormData): Promise<FieldState> {
  const user = await requireCustomer(known(locale))
  const parsed = companyDetailsSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { saved: false, errors: issuesToFieldErrors(parsed.error) }
  await updateCompany(createServiceClient(), user.companyId, parsed.data)
  refresh()
  return { saved: true, errors: {} }
}

export async function saveSite(locale: Locale, form: FormData): Promise<FieldState> {
  const user = await requireCustomer(known(locale))
  const parsed = siteSchema.safeParse({ address: form.get('address') })
  if (!parsed.success) return { saved: false, errors: issuesToFieldErrors(parsed.error) }
  await addSite(createServiceClient(), user.companyId, parsed.data.address)
  refresh()
  return { saved: true, errors: {} }
}

export async function dropSite(locale: Locale, siteId: string): Promise<void> {
  const user = await requireCustomer(known(locale))
  await removeSite(createServiceClient(), user.companyId, siteId)
  refresh()
}
