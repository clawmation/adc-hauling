import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { localePath, type Locale } from '@/i18n/locales'
import { createServiceClient } from '../supabase'
import { deleteSession, userForSession, type AppUser } from './sessions'

const COOKIE = 'adc_session'

/** The signed-in user, or null. Read once per request. */
export const currentUser = cache(async (): Promise<AppUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value
  return token ? userForSession(createServiceClient(), token, new Date()) : null
})

/** The signed-in owner; anyone else goes to the owner's login. Every admin page and action calls it. */
export async function requireOwner(): Promise<AppUser> {
  const user = await currentUser()
  if (user?.role !== 'owner') redirect('/admin/login')
  return user
}

/** The signed-in user with their company; anyone else goes to the business login. Every account page and action calls it. */
export async function requireCustomer(locale: Locale): Promise<AppUser & { companyId: string }> {
  const user = await currentUser()
  if (!user?.companyId) redirect(localePath(locale, '/account/login'))
  return { ...user, companyId: user.companyId }
}

/** Only in a server action or route handler: pages can't set cookies. */
export async function setSessionCookie(token: string, expires: Date): Promise<void> {
  ;(await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires,
  })
}

/** Ends the session on the server too, so a copy of the cookie stops working. */
export async function endSession(): Promise<void> {
  const jar = await cookies()
  const token = jar.get(COOKIE)?.value
  if (token) await deleteSession(createServiceClient(), token)
  jar.delete(COOKIE)
}
