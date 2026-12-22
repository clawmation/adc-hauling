import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
  approveBusiness,
  getRequest,
  listCompanies,
  listRequests,
  setApplicationDeclined,
  updateJob,
} from '@/lib/server/accounts/admin-repo'
import { createSession, deleteSession, userForSession } from '@/lib/server/accounts/sessions'
import { anon, db, marker } from '../helpers/db'
import { makeDemo, removeDemo, signInAs, type Demo } from '../helpers/demo'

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
      frequency: 'monthly',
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
