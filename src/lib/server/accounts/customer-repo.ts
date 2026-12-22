import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { JobStatus } from '@/lib/admin/jobs'
import type { CompanyDetails } from '@/lib/validation/quote'
import type { SubmitColumns } from '../quotes-repo'
import { isUuid } from './ids'

// Every query here takes the company id from the signed-in user, never from the browser, so a
// customer only ever reads or changes its own rows.

export type Site = { id: string; address: string }

export type Pickup = {
  id: string
  submittedAt: string | null
  address: string | null
  description: string | null
  jobStatus: JobStatus
  priceCents: number | null
  scheduledDate: string | null
}

export type CompanyInfo = CompanyDetails & { company: string }


export async function getCompany(db: SupabaseClient, companyId: string): Promise<CompanyInfo> {
  const { data: c } = await db
    .from('companies')
    .select('name, contact_name, phone, email, frequency')
    .eq('id', companyId)
    .single()
    .throwOnError()
  return { company: c.name, name: c.contact_name ?? '', phone: c.phone ?? '', email: c.email, frequency: c.frequency }
}

export async function updateCompany(db: SupabaseClient, companyId: string, d: CompanyDetails): Promise<void> {
  await db
    .from('companies')
    .update({ contact_name: d.name, phone: d.phone, email: d.email, frequency: d.frequency })
    .eq('id', companyId)
    .throwOnError()
}

/** The company's sites, oldest first, without the ones it removed. */
export async function listSites(db: SupabaseClient, companyId: string): Promise<Site[]> {
  const { data } = await db
    .from('company_sites')
    .select('id, address')
    .eq('company_id', companyId)
    .eq('active', true)
    .order('created_at')
    .order('id')
    .throwOnError()
  return data
}

export async function addSite(db: SupabaseClient, companyId: string, address: string): Promise<void> {
  await db.from('company_sites').insert({ company_id: companyId, address }).throwOnError()
}

/** Takes a site off the list. The row stays, since past pickups point at it. */
export async function removeSite(db: SupabaseClient, companyId: string, siteId: string): Promise<void> {
  if (!isUuid(siteId)) return
  await db.from('company_sites').update({ active: false }).eq('id', siteId).eq('company_id', companyId).throwOnError()
}

/** The company's pickups, newest first. Its account application is not one. */
export async function listPickups(db: SupabaseClient, companyId: string): Promise<Pickup[]> {
  const { data } = await db
    .from('quote_requests')
    .select('id, submitted_at, address, description, job_status, price_cents, scheduled_date')
    .eq('company_id', companyId)
    .eq('kind', 'business')
    .in('status', ['new', 'notified', 'failed'])
    .order('submitted_at', { ascending: false })
    .limit(200)
    .throwOnError()
  return data.map((r) => ({
    id: r.id,
    submittedAt: r.submitted_at,
    address: r.address,
    description: r.description,
    jobStatus: r.job_status,
    priceCents: r.price_cents,
    scheduledDate: r.scheduled_date,
  }))
}

/**
 * Points an unsent request at one of the company's sites and returns what the request takes from
 * the account: who to contact and where. Null when the company has no such site.
 */
export async function claimSiteForPickup(
  db: SupabaseClient,
  requestId: string,
  companyId: string,
  siteId: string,
): Promise<SubmitColumns | null> {
  const { data: site } = await db
    .from('company_sites')
    .select('address')
    .eq('id', siteId)
    .eq('company_id', companyId)
    .eq('active', true)
    .maybeSingle()
    .throwOnError()
  if (!site) return null
  await db
    .from('quote_requests')
    .update({ site_id: siteId })
    .eq('id', requestId)
    .eq('company_id', companyId)
    .eq('status', 'uploading')
    .throwOnError()
  const c = await getCompany(db, companyId)
  return {
    company: c.company,
    name: c.name || null,
    phone: c.phone || null,
    email: c.email,
    address: site.address,
    zip: /\b(\d{5})(?:-\d{4})?\s*$/.exec(site.address)?.[1] ?? null,
  }
}

/** A demo request is never emailed about, so it goes straight to `notified`. */
export async function markDemoHandled(db: SupabaseClient, requestId: string): Promise<void> {
  await db.from('quote_requests').update({ status: 'notified' }).eq('id', requestId).eq('is_demo', true).throwOnError()
}
