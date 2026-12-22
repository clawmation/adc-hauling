import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import {
  approveBusiness,
  getRequest,
  listCompanies,
  listRequests,
  setApplicationDeclined,
  setCompanyActive,
  updateJob,
} from '@/lib/server/accounts/admin-repo'
import {
  addSite,
  claimSiteForPickup,
  getCompany,
  listPickups,
  listSites,
  removeSite,
  updateCompany,
} from '@/lib/server/accounts/customer-repo'
import { acceptLoginLink, createLoginLink, savePasswordWith } from '@/lib/server/accounts/login-links'
import { createSession, deleteSession, userForSession, type AppUser } from '@/lib/server/accounts/sessions'
import { hashToken } from '@/lib/server/crypto'
import { handleStartQuote } from '@/lib/server/handlers/start-quote'
import { handleSubmitQuote } from '@/lib/server/handlers/submit-quote'
import { anon, db, marker, track } from '../helpers/db'
import { post, testDeps } from '../helpers/deps'
import { makeDemo, removeDemo, signInAs, type Demo } from '../helpers/demo'
import { submitReq } from '../helpers/quote-flow'

let demo: Demo
beforeAll(async () => {
  demo = await makeDemo(db, marker)
})
afterAll(() => removeDemo(db, marker))

const job = { status: 'scheduled', price: 42050, date: '2026-12-30' } as const

describe('sessions', () => {
  test('a session works until it is logged out or expires', async () => {
    const { userId, token } = await signInAs(db, demo, 'owner')
    const user = { id: userId, role: 'owner', companyId: demo.companyId, isDemo: true }
    expect(await userForSession(db, token, new Date())).toEqual(user)
    expect(await userForSession(db, `${token}x`, new Date())).toBeNull()
    expect(await userForSession(db, token, new Date(Date.now() + 31 * 86_400_000))).toBeNull()

    const { data } = await db.from('app_sessions').select('token_hash').eq('user_id', userId).throwOnError()
    expect(data).toHaveLength(1)
    expect(data[0].token_hash).not.toContain(token)

    await deleteSession(db, token)
    expect(await userForSession(db, token, new Date())).toBeNull()
  })
  test('a customer whose company is turned off is signed out', async () => {
    const { token } = await signInAs(db, demo, 'customer')
    expect((await userForSession(db, token, new Date()))?.role).toBe('customer')
    await db.from('companies').update({ active: false }).eq('id', demo.companyId).throwOnError()
    expect(await userForSession(db, token, new Date())).toBeNull()
    await db.from('companies').update({ active: true }).eq('id', demo.companyId).throwOnError()
  })
  test('a new login clears the expired ones', async () => {
    const { userId } = await signInAs(db, demo, 'owner')
    await createSession(db, userId, new Date(Date.now() + 40 * 86_400_000))
    const { data } = await db.from('app_sessions').select('token_hash').eq('user_id', userId).throwOnError()
    expect(data).toHaveLength(1)
  })
})

describe('the owner side', () => {
  test('demo and real rows never mix, for reading or writing', async () => {
    const id = demo.ids.new
    const ids = async (isDemo: boolean) => (await listRequests(db, isDemo, 'quotes')).map((r) => r.id)
    expect(await ids(true)).toEqual(expect.arrayContaining(Object.values(demo.ids)))
    expect(await ids(false)).not.toEqual(expect.arrayContaining([id]))
    expect((await listCompanies(db, true)).some((c) => c.id === demo.companyId)).toBe(true)
    expect((await listCompanies(db, false)).some((c) => c.id === demo.companyId)).toBe(false)

    expect(await getRequest(db, false, id)).toBeNull()
    expect(await updateJob(db, false, id, job)).toBe(false)
    expect(await approveBusiness(db, false, demo.applicationId)).toBeNull()
    expect(await setApplicationDeclined(db, false, demo.applicationId, true)).toBe(false)
    expect((await getRequest(db, true, id))?.jobStatus).toBe('new')
  })
  test('a request shows its photos through links that open', async () => {
    const r = await getRequest(db, true, demo.ids.new)
    expect(r).toMatchObject({ name: 'Maria Sample', kind: 'home', zip: '77007', contactPref: 'text', photoCount: 1 })
    const res = await fetch(r!.photos[0].url)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
  })
  test('saves the price, date and status', async () => {
    expect(await updateJob(db, true, demo.ids.quoted, job)).toBe(true)
    expect(await getRequest(db, true, demo.ids.quoted)).toMatchObject({ jobStatus: 'scheduled', priceCents: 42050, scheduledDate: '2026-12-30' })
  })
  test('ids that are not ids find nothing', async () => {
    for (const id of ['', 'x', "' or 1=1", '00000000-0000-0000-0000-000000000000']) {
      expect(await getRequest(db, true, id)).toBeNull()
      expect(await updateJob(db, true, id, job)).toBe(false)
      expect(await approveBusiness(db, true, id)).toBeNull()
    }
    // an application is approved or declined, never priced
    expect(await updateJob(db, true, demo.applicationId, job)).toBe(false)
  })
  test('approving makes one company with a site per line, even when clicked twice', async () => {
    expect(await setApplicationDeclined(db, true, demo.applicationId, true)).toBe(true)
    expect((await getRequest(db, true, demo.applicationId))?.jobStatus).toBe('declined')

    const made = await Promise.all([approveBusiness(db, true, demo.applicationId), approveBusiness(db, true, demo.applicationId)])
    const [companyId] = made.filter((id) => id !== null)
    expect(made.filter((id) => id !== null)).toHaveLength(1)
    expect((await listCompanies(db, true)).find((c) => c.id === companyId)).toEqual({
      id: companyId,
      name: 'Sample Property Group',
      contactName: 'Kim Sample',
      phone: '+17135550113',
      email: 'kim@example.com',
      active: true,
      loginEmail: null,
      sites: expect.arrayContaining(['500 Elm St, Houston, TX 77006', '815 Pine Rd, Houston, TX 77018']),
    })
    expect(await setApplicationDeclined(db, true, demo.applicationId, true)).toBe(false)
  })
})

test('the database refuses to mix demo and real, or one company and another', async () => {
  const [{ data: company }, { data: site }] = await Promise.all([
    db.from('companies').insert({ is_demo: true, locale: 'en', name: `${marker}:Demo` }).select('id').single().throwOnError(),
    db.from('company_sites').select('id').eq('company_id', demo.companyId).limit(1).single().throwOnError(),
  ])
  const code = async (q: PromiseLike<{ error: { code: string } | null }>) => (await q).error?.code
  expect(await code(db.from('app_users').insert({ role: 'customer', is_demo: false, company_id: company.id }))).toBe('23503')
  expect(await code(db.from('quote_requests').update({ company_id: company.id, site_id: site.id }).eq('id', demo.ids.new))).toBe('23503')
  expect(await code(db.from('quote_requests').update({ site_id: site.id }).eq('id', demo.ids.new))).toBe('23514')
  // a company with requests can only be turned off
  expect(await code(db.from('companies').delete().eq('id', demo.companyId))).toBe('23503')
})

test('the public key reads and calls nothing', async () => {
  for (const table of ['companies', 'company_sites', 'app_users', 'app_sessions', 'login_links'])
    expect((await anon.from(table).select('*').limit(1)).error?.code, table).toBe('42501')
  expect((await anon.rpc('approve_business', { p_id: demo.applicationId, p_demo: true })).error?.code).toBe('42501')
})

describe('the business side', () => {
  test('a company sees only its own pickups and sites', async () => {
    const other = (await db.from('companies').insert({ is_demo: true, locale: 'en', name: `${marker}:Demo` }).select('id').single().throwOnError()).data.id
    const pickups = await listPickups(db, demo.companyId)
    expect(pickups.map((p) => p.id).sort()).toEqual([demo.ids.done, demo.ids.scheduled].sort())
    expect(await listPickups(db, other)).toEqual([])
    expect(await listSites(db, other)).toEqual([])

    const [site] = await listSites(db, demo.companyId)
    await removeSite(db, other, site.id)
    expect((await listSites(db, demo.companyId)).map((s) => s.id)).toContain(site.id)
    expect(await claimSiteForPickup(db, demo.ids.new, other, site.id)).toBeNull()
  })
  test('adds and removes a site, and changes its details', async () => {
    await addSite(db, demo.companyId, '1 Test Way, Houston, TX 77003')
    const added = (await listSites(db, demo.companyId)).find((s) => s.address.startsWith('1 Test Way'))!
    await removeSite(db, demo.companyId, added.id)
    expect((await listSites(db, demo.companyId)).map((s) => s.id)).not.toContain(added.id)

    const details = { name: 'Sam Demo', phone: '+17135550119', email: 'sam@example.com', frequency: 'weekly' as const }
    await updateCompany(db, demo.companyId, details)
    expect(await getCompany(db, demo.companyId)).toEqual({ company: demo.name, ...details })
  })
})

describe('login links', () => {
  const savePassword = async () => 'weak' as const
  // Each run's companies need their own email: a login email belongs to one company.
  const email = `${marker}@example.com`
  beforeAll(() => db.from('companies').update({ email }).eq('id', demo.companyId).throwOnError())

  test('only a turned-on company of the same kind, with an email, gets one', async () => {
    const now = new Date()
    expect(await createLoginLink(db, false, demo.companyId, now)).toEqual({ ok: false, error: 'gone' })
    expect(await createLoginLink(db, true, 'x', now)).toEqual({ ok: false, error: 'gone' })
    await setCompanyActive(db, true, demo.companyId, false)
    expect(await createLoginLink(db, true, demo.companyId, now)).toEqual({ ok: false, error: 'off' })
    await setCompanyActive(db, true, demo.companyId, true)
  })
  test('a new link ends the old one, and an expired or turned-off one is refused', async () => {
    const now = new Date()
    await db.from('app_users').delete().eq('company_id', demo.companyId).throwOnError()
    const [a, b] = [await createLoginLink(db, true, demo.companyId, now), await createLoginLink(db, true, demo.companyId, now)]
    if (!a.ok || !b.ok) throw new Error('no link')
    expect(b).toMatchObject({ email, locale: 'en' })
    const long = 'long enough password'
    const use = (token: string, at = now, password = long) => acceptLoginLink(db, token, password, at, savePassword)
    expect(await use(a.token)).toEqual({ ok: false, error: 'link' })
    expect(await use('made up')).toEqual({ ok: false, error: 'link' })
    expect(await use(b.token, new Date(now.getTime() + 8 * 86_400_000))).toEqual({ ok: false, error: 'link' })
    expect(await use(b.token, now, 'short')).toEqual({ ok: false, error: 'short' })
    // a refused password leaves the link working
    expect(await use(b.token)).toEqual({ ok: false, error: 'weak' })
    expect(await use(b.token)).toEqual({ ok: false, error: 'weak' })
    await setCompanyActive(db, true, demo.companyId, false)
    expect(await use(b.token)).toEqual({ ok: false, error: 'link' })
    await setCompanyActive(db, true, demo.companyId, true)
  })
})

test('a link never changes the password of a login that already belongs to someone', async () => {
  // Supabase's admin calls are stand-ins here, so no login is made or changed.
  const updateUserById = vi.fn(async () => ({ data: {}, error: null }))
  const admin = {
    createUser: async () => ({ data: { user: null }, error: { code: 'email_exists' } }),
    listUsers: async () => ({ data: { users: [{ id: 'taken', email: 'owner@example.com' }] }, error: null }),
    updateUserById,
  }
  const fake = (linked: object | null) => {
    const q = { select: () => q, eq: () => q, maybeSingle: () => q, throwOnError: async () => ({ data: linked }) }
    return { auth: { admin }, from: () => q } as unknown as typeof db
  }
  const login = { email: 'owner@example.com', authUserId: null }
  await expect(savePasswordWith(fake({ id: 'u' }))(login, 'long enough password')).rejects.toThrow('another login')
  expect(updateUserById).not.toHaveBeenCalled()
  expect(await savePasswordWith(fake(null))(login, 'long enough password')).toBe('taken')
  expect(updateUserById).toHaveBeenCalledOnce()
})

test('a link works for a demo owner, never for a real one', async () => {
  const hashes = ['demo', 'real'].map((kind) => hashToken(`${marker}:${kind}`))
  const { data: users } = await db
    .from('app_users')
    .insert([true, false].map((is_demo) => ({ role: 'owner', is_demo, email: `${marker}-${is_demo}@example.com` })))
    .select('id, is_demo')
    .throwOnError()
  try {
    const expires_at = new Date(Date.now() + 60_000).toISOString()
    await db
      .from('login_links')
      .insert(users.map((u) => ({ user_id: u.id, token_hash: hashes[u.is_demo ? 0 : 1], expires_at })))
      .throwOnError()
    const save = vi.fn(async () => 'weak' as const)
    const open = (kind: string) => acceptLoginLink(db, `${marker}:${kind}`, 'long enough password', new Date(), save)
    expect(await open('real')).toEqual({ ok: false, error: 'link' })
    expect(save).not.toHaveBeenCalled()
    // the stand-in refuses the password, so no Supabase login is made
    expect(await open('demo')).toEqual({ ok: false, error: 'weak' })
    expect(save).toHaveBeenCalledOnce()
  } finally {
    await db.from('app_users').delete().in('id', users.map((u) => u.id)).throwOnError()
  }
})

describe('asking for a pickup', () => {
  const customer: AppUser = { id: 'u', role: 'customer', companyId: '', isDemo: true }
  const as = (u: AppUser | null) => async () => u
  const start = (u: AppUser | null) =>
    handleStartQuote(post({ action: 'start', form: 'pickup', locale: 'en', website: '', photos: [] }), testDeps(), as(u))

  test('needs a signed-in business, and stays with its company', async () => {
    const me = { ...customer, companyId: demo.companyId }
    expect((await start(null)).status).toBe(401)
    expect((await start({ ...customer, companyId: null })).status).toBe(401)

    const { quoteId, submitToken } = (await (await start(me)).json()) as { quoteId: string; submitToken: string }
    track(quoteId)
    await db.from('quote_requests').update({ ip_hash: `${marker}:handler` }).eq('id', quoteId).throwOnError()

    const [site] = await listSites(db, demo.companyId)
    const send = (u: AppUser | null, siteId = site.id) =>
      handleSubmitQuote(
        submitReq({ form: 'pickup', submitToken, fields: { siteId, description: 'Old doors', preferredDate: '' }, photos: [] }),
        quoteId,
        testDeps(),
        as(u),
      ).then(async ({ response, afterSend }) => ({ status: response.status, body: await response.json(), afterSend }))

    // someone else's session, or none; a site that isn't the company's; or the public form's fields
    expect((await send(null)).status).toBe(401)
    expect((await send({ ...me, companyId: '00000000-0000-4000-8000-000000000000' })).status).toBe(401)
    expect((await send({ ...me, isDemo: false })).status).toBe(401)
    expect((await send(me, '00000000-0000-4000-8000-000000000000')).body).toEqual({ error: 'invalid', fields: { siteId: 'required' } })
    const asQuote = await handleSubmitQuote(submitReq({ form: 'quote', submitToken, photos: [] }), quoteId, testDeps(), as(me))
    expect(asQuote.response.status).toBe(400)

    // sent, never emailed about since it is demo data
    expect(await send(me)).toEqual({ status: 200, body: { ok: true }, afterSend: null })
    const { data: row } = await db.from('quote_requests').select('*').eq('id', quoteId).single().throwOnError()
    const c = await getCompany(db, demo.companyId)
    expect(row).toMatchObject({
      status: 'notified', kind: 'business', is_demo: true, company_id: demo.companyId, site_id: site.id,
      company: demo.name, name: c.name, phone: c.phone, email: c.email, address: site.address, zip: site.address.slice(-5), description: 'Old doors',
    })
    expect((await listPickups(db, demo.companyId))[0].id).toBe(quoteId)
    expect((await getRequest(db, true, quoteId))?.company).toBe(demo.name)
  })
})
