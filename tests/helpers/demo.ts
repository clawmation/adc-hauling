import type { SupabaseClient } from '@supabase/supabase-js'
import { seedDemo } from '../../scripts/demo-data.mjs'
import { createSession } from '@/lib/server/accounts/sessions'
import { deleteQuoteFolder } from '@/lib/server/photo-storage'

// Demo rows for one test run, in the shared production project. The company and its requests are
// named after the run's marker, so they are deleted exactly and the stale sweep knows them. The
// users have no Supabase login (auth_user_id is null): tests sign in with a session row instead.

const demoName = (marker: string) => `${marker}:Demo`

export type Demo = { companyId: string; name: string; ids: { [description: string]: string }; applicationId: string }

export async function makeDemo(db: SupabaseClient, marker: string): Promise<Demo> {
  const name = demoName(marker)
  const companyId = await seedDemo(db, name)
  const { data } = await db.from('quote_requests').select('id, kind, name, job_status').eq('ip_hash', name).throwOnError()
  return {
    companyId,
    name,
    ids: Object.fromEntries(data.filter((r) => r.kind !== 'business_account').map((r) => [r.job_status as string, r.id as string])),
    applicationId: data.find((r) => r.kind === 'business_account')!.id,
  }
}

/** A demo user of the run's company and a session token for it. Deleted with the company. */
export async function signInAs(db: SupabaseClient, demo: Demo, role: 'owner' | 'customer'): Promise<{ userId: string; token: string }> {
  const { data } = await db
    .from('app_users')
    .insert({ role, is_demo: true, company_id: demo.companyId })
    .select('id')
    .single()
    .throwOnError()
  const { token } = await createSession(db, data.id, new Date())
  return { userId: data.id, token }
}

/** Deletes the run's demo rows: requests with their photos, then every company named after the marker or approved from one of them. */
export async function removeDemo(db: SupabaseClient, marker: string): Promise<void> {
  const { data } = await db.from('quote_requests').select('id, company_id').eq('ip_hash', demoName(marker)).throwOnError()
  for (const { id } of data) await deleteQuoteFolder(db, id)
  const companies = [...new Set(data.map((r) => r.company_id as string | null).filter((id) => id !== null))]
  if (data.length > 0) await db.from('quote_requests').delete().in('id', data.map((r) => r.id)).throwOnError()
  if (companies.length > 0) await db.from('companies').delete().in('id', companies).eq('is_demo', true).throwOnError()
  await db.from('companies').delete().eq('name', demoName(marker)).eq('is_demo', true).throwOnError()
}
