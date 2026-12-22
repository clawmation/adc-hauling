// The demo logins' sample data: one company with two sites, a few requests and one application
// waiting for approval. Every row has is_demo set, so the owner's own pages never show it, and
// every request is already `notified`, so no email is ever sent for it.
import { readFileSync } from 'node:fs'

const COMPANY = 'Demo Company'
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString()

/**
 * Adds the sample data unless it is already there. Returns the demo company's id.
 * @param {import('@supabase/supabase-js').SupabaseClient} db the service client
 * @param {string} [name] the company's name; tests pass their own
 * @returns {Promise<string>}
 */
export async function seedDemo(db, name = COMPANY) {
  const { data: found } = await db.from('companies').select('id').eq('is_demo', true).eq('name', name).limit(1).throwOnError()
  if (found.length > 0) return found[0].id

  let companyId = null
  const requestIds = []
  try {
    const { data: company } = await db
      .from('companies')
      .insert({
        is_demo: true, locale: 'en', name, contact_name: 'Alex Demo', phone: '+17135550110', email: 'alex@example.com', frequency: 'every_two_weeks',
      })
      .select('id')
      .single()
      .throwOnError()
    companyId = company.id
    const { data: sites } = await db
      .from('company_sites')
      .insert([{ company_id: company.id, address: '100 Main St, Houston, TX 77002' }, { company_id: company.id, address: '2400 Oak Ave, Houston, TX 77019' }])
      .select('id, address')
      .throwOnError()

    const base = { is_demo: true, locale: 'en', status: 'notified', submit_token_hash: 'demo', ip_hash: name === COMPANY ? 'demo' : name }
    const pickup = { ...base, kind: 'business', company: name, name: 'Alex Demo', phone: '+17135550110', email: 'alex@example.com', contact_pref: 'email', company_id: company.id }
    // One insert per row: rows in a bulk insert must all name the same columns.
    const rows = [
      { ...base, kind: 'home', name: 'Maria Sample', phone: '+17135550111', contact_pref: 'text', zip: '77007', description: 'Old sofa, two armchairs and a broken recliner in the garage.', submitted_at: ago(3), job_status: 'new', photo: 'furniture' },
      { ...base, kind: 'home', locale: 'es', name: 'Jorge Sample', phone: '+17135550112', email: 'jorge@example.com', contact_pref: 'call', zip: '77009', description: 'Refrigerador viejo y una lavadora.', submitted_at: ago(20), job_status: 'quoted', price_cents: 18000 },
      { ...pickup, site_id: sites[0].id, address: sites[0].address, zip: '77002', description: 'Drywall and flooring from a renovation, about one truckload.', submitted_at: ago(30), job_status: 'scheduled', price_cents: 35000, scheduled_date: day(4), photo: 'renovation' },
      { ...pickup, site_id: sites[1].id, address: sites[1].address, zip: '77019', description: 'Unit cleanout: mattress, desk and boxes.', submitted_at: ago(240), job_status: 'done', price_cents: 28000, scheduled_date: day(-6) },
      { ...base, kind: 'business_account', company: 'Sample Property Group', name: 'Kim Sample', phone: '+17135550113', email: 'kim@example.com', site_count: 2, sites: '500 Elm St, Houston, TX 77006\n815 Pine Rd, Houston, TX 77018', frequency: 'monthly', description: 'Tenant move-out junk', submitted_at: ago(5), job_status: 'new' },
    ]
    for (const { photo, ...row } of rows) {
      const { data: request } = await db.from('quote_requests').insert(row).select('id').single().throwOnError()
      requestIds.push(request.id)
      if (!photo) continue
      const file = readFileSync(new URL(`../public/images/${photo}.jpg`, import.meta.url))
      const path = `quotes/${request.id}/0.jpg`
      const thumb = `quotes/${request.id}/0-thumb.jpg`
      for (const p of [path, thumb]) {
        const { error } = await db.storage.from('quote-photos').upload(p, file, { contentType: 'image/jpeg' })
        if (error) throw error
      }
      await db.from('quote_photos').insert({ quote_id: request.id, n: 0, path, thumb_path: thumb, bytes: file.length }).throwOnError()
    }
    return company.id
  } catch (e) {
    // Leave nothing half made, or the next run would find the company and stop there.
    for (const id of requestIds)
      await db.storage.from('quote-photos').remove([`quotes/${id}/0.jpg`, `quotes/${id}/0-thumb.jpg`])
    if (requestIds.length > 0) await db.from('quote_requests').delete().in('id', requestIds)
    if (companyId) await db.from('companies').delete().eq('id', companyId)
    throw e
  }
}
