'use server'
import { refresh, revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { jobSchema } from '@/lib/admin/jobs'
import { approveBusiness, setApplicationDeclined, updateJob } from '@/lib/server/accounts/admin-repo'
import { endSession, requireOwner, setSessionCookie } from '@/lib/server/accounts/current-user'
import { checkPassword, login, type LoginError } from '@/lib/server/accounts/login'
import { requireEnv } from '@/lib/server/env'
import { createServiceClient } from '@/lib/server/supabase'

// Anyone can post to an action, so each one checks the session itself and reads only what it needs.

export type LoginState = { error: LoginError | null; email: string }

export async function ownerLogin(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get('email') ?? '')
  const result = await login({ email, password: form.get('password') }, (user) => user.role === 'owner', {
    db: createServiceClient(),
    now: () => new Date(),
    ipSalt: requireEnv('IP_HASH_SALT'),
    headers: await headers(),
    checkPassword,
  })
  if (!result.ok) return { error: result.error, email }
  await setSessionCookie(result.token, result.expiresAt)
  redirect('/admin')
}

export async function ownerLogout(): Promise<void> {
  await endSession()
  redirect('/admin/login')
}

export type JobState = { saved: boolean; errors: Partial<Record<'status' | 'price' | 'date' | 'form', string>> }

export async function saveJob(id: string, _: JobState, form: FormData): Promise<JobState> {
  const user = await requireOwner()
  const parsed = jobSchema.safeParse({
    status: form.get('status') ?? '',
    price: String(form.get('price') ?? ''),
    date: String(form.get('date') ?? ''),
  })
  if (!parsed.success) {
    const errors: JobState['errors'] = {}
    for (const issue of parsed.error.issues) errors[issue.path[0] as 'status' | 'price' | 'date'] ??= issue.message
    return { saved: false, errors }
  }
  if (!(await updateJob(createServiceClient(), user.isDemo, id, parsed.data)))
    return { saved: false, errors: { form: 'This request is no longer here.' } }
  refresh()
  return { saved: true, errors: {} }
}

export async function approve(id: string): Promise<void> {
  const user = await requireOwner()
  await approveBusiness(createServiceClient(), user.isDemo, id)
  revalidatePath('/admin/businesses')
  redirect('/admin/businesses')
}

export async function setDeclined(id: string, declined: boolean): Promise<void> {
  const user = await requireOwner()
  await setApplicationDeclined(createServiceClient(), user.isDemo, id, declined)
  refresh()
}
