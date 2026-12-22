import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { JobFields, JobStatus } from '@/lib/admin/jobs'
import { signedUrls } from '../photo-storage'
import type { QuoteRow } from '../quotes-repo'
import { isUuid } from './ids'

// Every query here takes `demo` from the signed-in user and filters on it, so the demo login never
// sees or changes a real row, and the owner never sees a demo one.

const LIST_LIMIT = 500
const PHOTO_URL_SECONDS = 3600
/** Submitted requests; `uploading` ones are still being filled in. */
const SUBMITTED = ['new', 'notified', 'failed']

export type RequestSummary = {
  id: string
  kind: QuoteRow['kind']
  submittedAt: string | null
  name: string | null
  company: string | null
  zip: string | null
  description: string | null
  jobStatus: JobStatus
  priceCents: number | null
  scheduledDate: string | null
  companyId: string | null
  photoCount: number
}

export type RequestDetail = RequestSummary &
  Pick<QuoteRow, 'locale' | 'phone' | 'email' | 'contactPref' | 'address' | 'preferredDate' | 'siteCount' | 'sites' | 'frequency' | 'notes'> & {
    photos: { n: number; url: string; thumbUrl: string | null }[]
  }

export type Company = {
  id: string
  name: string
  contactName: string | null
  phone: string | null
  email: string | null
  sites: string[]
  /** Off means its people can't log in. */
  active: boolean
  /** The email it logs in with, once it has picked a password. */
  loginEmail: string | null
}

const SUMMARY =
  'id, kind, submitted_at, name, company, zip, description, job_status, price_cents, scheduled_date, company_id'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a PostgREST row, typed by the return value
const toSummary = (r: any, photoCount: number): RequestSummary => ({
  id: r.id,
  kind: r.kind,
  submittedAt: r.submitted_at,
  name: r.name,
  company: r.company,
  zip: r.zip,
  description: r.description,
  jobStatus: r.job_status,
  priceCents: r.price_cents,
  scheduledDate: r.scheduled_date,
  companyId: r.company_id,
  photoCount,
})

/** Submitted quote requests, or account applications, newest first. The real list skips rows made by tests. */
export async function listRequests(db: SupabaseClient, demo: boolean, which: 'quotes' | 'applications'): Promise<RequestSummary[]> {
  let q = db
    .from('quote_requests')
    .select(`${SUMMARY}, quote_photos(count)`)
    .eq('is_demo', demo)
    .in('status', SUBMITTED)
    .in('kind', which === 'quotes' ? ['home', 'business'] : ['business_account'])
  if (!demo) q = q.or('ip_hash.is.null,ip_hash.not.like.test-*')
  const { data } = await q.order('submitted_at', { ascending: false }).limit(LIST_LIMIT).throwOnError()
  return data.map((r) => toSummary(r, (r.quote_photos as unknown as { count: number }[])[0]?.count ?? 0))
}

/** One submitted request with links to its photos (good for an hour), or null when this user has no such request. */
export async function getRequest(db: SupabaseClient, demo: boolean, id: string): Promise<RequestDetail | null> {
  if (!isUuid(id)) return null
  const { data: r } = await db
    .from('quote_requests')
    .select(
      `${SUMMARY}, locale, phone, email, contact_pref, address, preferred_date, site_count, sites, frequency, notes, quote_photos(n, path, thumb_path)`,
    )
    .eq('id', id)
    .eq('is_demo', demo)
    .in('status', SUBMITTED)
    .maybeSingle()
    .throwOnError()
  if (!r) return null
  const urls = await signedUrls(
    db,
    r.quote_photos.flatMap((p) => (p.thumb_path ? [p.path, p.thumb_path] : [p.path])),
    PHOTO_URL_SECONDS,
  )
  // A photo whose file is gone is left out, so the rest of the request still opens.
  const photos = [...r.quote_photos]
    .sort((a, b) => a.n - b.n)
    .flatMap((p) => {
      const url = urls.get(p.path)
      return url ? [{ n: p.n as number, url, thumbUrl: urls.get(p.thumb_path) ?? null }] : []
    })
  return {
    ...toSummary(r, r.quote_photos.length),
    locale: r.locale,
    phone: r.phone,
    email: r.email,
    contactPref: r.contact_pref,
    address: r.address,
    preferredDate: r.preferred_date,
    siteCount: r.site_count,
    sites: r.sites,
    frequency: r.frequency,
    notes: r.notes,
    photos,
  }
}

/** Saves the owner's status, price and date. False when this user has no such quote request. */
export async function updateJob(db: SupabaseClient, demo: boolean, id: string, job: JobFields): Promise<boolean> {
  if (!isUuid(id)) return false
  const { data } = await db
    .from('quote_requests')
    .update({ job_status: job.status, price_cents: job.price, scheduled_date: job.date })
    .eq('id', id)
    .eq('is_demo', demo)
    .in('status', SUBMITTED)
    .in('kind', ['home', 'business'])
    .select('id')
    .throwOnError()
  return data.length === 1
}

/** Makes a company from an account application; its id, or null when there is none to approve. */
export async function approveBusiness(db: SupabaseClient, demo: boolean, id: string): Promise<string | null> {
  if (!isUuid(id)) return null
  const { data } = await db.rpc('approve_business', { p_id: id, p_demo: demo }).throwOnError()
  return data
}

/** Declines an application that has not been approved, or puts a declined one back. */
export async function setApplicationDeclined(db: SupabaseClient, demo: boolean, id: string, declined: boolean): Promise<boolean> {
  if (!isUuid(id)) return false
  const { data } = await db
    .from('quote_requests')
    .update({ job_status: declined ? 'declined' : 'new' })
    .eq('id', id)
    .eq('is_demo', demo)
    .eq('kind', 'business_account')
    .is('company_id', null)
    .select('id')
    .throwOnError()
  return data.length === 1
}

/** Approved companies by name, with their sites. */
export async function listCompanies(db: SupabaseClient, demo: boolean): Promise<Company[]> {
  const { data } = await db
    .from('companies')
    .select('id, name, contact_name, phone, email, active, company_sites(address, active, created_at), app_users(email, role, auth_user_id)')
    .eq('is_demo', demo)
    .order('name')
    .limit(LIST_LIMIT)
    .throwOnError()
  return data.map((c) => ({
    id: c.id,
    name: c.name,
    contactName: c.contact_name,
    phone: c.phone,
    email: c.email,
    active: c.active,
    loginEmail: c.app_users.find((u) => u.role === 'customer' && u.auth_user_id)?.email ?? null,
    sites: c.company_sites.filter((s) => s.active).sort((a, b) => a.created_at.localeCompare(b.created_at)).map((s) => s.address as string),
  }))
}

/** Turns a company's logins off, at once and for every browser, or back on. Old sessions and links stay ended. */
export async function setCompanyActive(db: SupabaseClient, demo: boolean, id: string, active: boolean): Promise<void> {
  if (!isUuid(id)) return
  await db.from('companies').update({ active }).eq('id', id).eq('is_demo', demo).throwOnError()
  if (active) return
  // business logins only: this never logs an owner out
  const { data } = await db
    .from('app_users')
    .select('id')
    .eq('company_id', id)
    .eq('is_demo', demo)
    .eq('role', 'customer')
    .throwOnError()
  const users = data.map((u) => u.id as string)
  if (users.length === 0) return
  await db.from('app_sessions').delete().in('user_id', users).throwOnError()
  await db.from('login_links').delete().in('user_id', users).throwOnError()
}
