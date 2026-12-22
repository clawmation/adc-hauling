import type { SupabaseClient } from '@supabase/supabase-js'
import { SUBMIT_TOKEN_TTL_MS } from '@/lib/server/handlers/start-quote'
import { handleSubmitQuote, type SubmitResult } from '@/lib/server/handlers/submit-quote'
import { BUCKET, listUploaded, removePaths } from '@/lib/server/photo-storage'
import { getQuote } from '@/lib/server/quotes-repo'
import { db } from '../helpers/db'
import { testDeps } from '../helpers/deps'
import { createMemorySender } from '../helpers/memory-sender'
import { JPEG, manifest, quarantine, quoteFields, startAndUpload, submitReq } from '../helpers/quote-flow'

// Rows here start through the real start handler, so they carry the run's marker in ip_hash
// and are tracked for cleanup. A test that leaves a row `new` either sends (it ends
// `notified`, with the memory sender) or quarantines it, so the notify cron never sees it.
const memory = createMemorySender()
const deps = testDeps({ email: memory })

beforeEach(() => {
  memory.tried.length = 0
  memory.sent.length = 0
})

const photoRows = async (id: string) => {
  const { data } = await db
    .from('quote_photos')
    .select('n, path, thumb_path, width, height, bytes')
    .eq('quote_id', id)
    .order('n')
    .throwOnError()
  return data
}

const status = async (id: string) => (await getQuote(db, id))!.status

/** The real service client with some members replaced, for tests that need a race or a failure. */
const dbWith = (over: Record<string, unknown>): SupabaseClient =>
  new Proxy(db, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in over) return over[prop]
      const v = Reflect.get(target, prop, target)
      return typeof v === 'function' ? v.bind(target) : v
    },
  })

test('valid submit saves fields and photos, returns afterSend', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const { response, afterSend } = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, deps)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(afterSend).not.toBeNull()
  // Sent before anything else, so the row is `new` for as short a time as possible.
  await afterSend!()
  expect(memory.sent).toHaveLength(2)

  const row = await getQuote(db, quoteId)
  expect(row).toMatchObject({
    status: 'notified',
    kind: 'business',
    zip: '02134',
    phone: '+15555550100',
    name: 'Test Lan',
    email: 'lan@example.com',
    contactPref: 'text',
    description: 'Old drywall and two doors',
    preferredDate: null,
    address: null,
  })
  expect(row!.submittedAt).not.toBeNull()
  expect(await photoRows(quoteId)).toEqual([
    { n: 0, path: `quotes/${quoteId}/0.jpg`, thumb_path: `quotes/${quoteId}/0-thumb.jpg`, width: 1, height: 1, bytes: JPEG.length },
  ])
})

test('second submit with same token is a no-op', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const body = { submitToken, photos: manifest(uploads) }
  const first = await handleSubmitQuote(submitReq(body), quoteId, deps)
  expect(first.response.status).toBe(200)
  await first.afterSend!()
  expect(memory.sent).toHaveLength(2)

  const second = await handleSubmitQuote(submitReq(body), quoteId, deps)
  expect(second.response.status).toBe(200)
  expect(await second.response.json()).toEqual({ ok: true })
  expect(second.afterSend).toBeNull()
  expect(memory.sent).toHaveLength(2)
  expect(await status(quoteId)).toBe('notified')
  expect(await photoRows(quoteId)).toHaveLength(1)
})

test('expired token returns 410', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  // Measured from the row's created_at, so local clock skew can't move the boundary.
  const createdAt = Date.parse((await getQuote(db, quoteId))!.createdAt)
  const body = { submitToken, photos: manifest(uploads) }
  const late = await handleSubmitQuote(submitReq(body), quoteId, testDeps({ now: () => new Date(createdAt + SUBMIT_TOKEN_TTL_MS + 1000) }))
  expect(late.response.status).toBe(410)
  expect(await late.response.json()).toEqual({ error: 'expired' })
  expect(late.afterSend).toBeNull()
  // A clock that can't be read counts as expired.
  const unreadable = await handleSubmitQuote(submitReq(body), quoteId, testDeps({ now: () => new Date(Number.NaN) }))
  expect(unreadable.response.status).toBe(410)
  expect(await status(quoteId)).toBe('uploading')
})

test('wrong token → 401, unknown id → 404', async () => {
  const { quoteId, uploads } = await startAndUpload(1)
  const photos = manifest(uploads)
  const wrong = await handleSubmitQuote(submitReq({ submitToken: 'wrong', photos }), quoteId, deps)
  expect(wrong.response.status).toBe(401)
  expect(await wrong.response.json()).toEqual({ error: 'token' })
  expect(wrong.afterSend).toBeNull()

  const unknown = await handleSubmitQuote(submitReq({ submitToken: 'x', photos }), crypto.randomUUID(), deps)
  expect(unknown.response.status).toBe(404)
  expect(await unknown.response.json()).toEqual({ error: 'not_found' })

  // An id that is not a uuid is turned away before any query: this db throws on any use.
  const noDb = testDeps({ db: {} as SupabaseClient })
  for (const bad of ['nope', `${quoteId}x`, '../x']) {
    const res = await handleSubmitQuote(submitReq({ submitToken: 'x', photos }), bad, noDb)
    expect(res.response.status).toBe(404)
    expect(await res.response.json()).toEqual({ error: 'not_found' })
  }
  expect(await status(quoteId)).toBe('uploading')
})

test('missing upload → 409 with its index', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(2)
  // As if photo 1 never finished uploading.
  await removePaths(db, [uploads[1].path])
  const res = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, deps)
  expect(res.response.status).toBe(409)
  expect(await res.response.json()).toEqual({ error: 'photos_missing', missing: [1] })
  expect(res.afterSend).toBeNull()

  // A promised thumbnail that is missing counts too.
  await removePaths(db, [uploads[0].thumbPath!])
  const both = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, deps)
  expect(await both.response.json()).toEqual({ error: 'photos_missing', missing: [0, 1] })
  expect(await status(quoteId)).toBe('uploading')
  // Nothing was removed on the way out.
  expect(await listUploaded(db, quoteId)).toEqual(new Set(['0.jpg', '1-thumb.jpg']))
})

test('invalid fields → 400 with message keys', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const photos = manifest(uploads)
  const res = await handleSubmitQuote(submitReq({ submitToken, photos, fields: { ...quoteFields, zip: '123' } }), quoteId, deps)
  expect(res.response.status).toBe(400)
  const body = await res.response.json()
  expect(body.error).toBe('invalid')
  expect(body.fields.zip).toBe('zip')
  expect(res.afterSend).toBeNull()

  const several = await handleSubmitQuote(
    submitReq({ submitToken, photos: [], fields: { ...quoteFields, kind: 'office', phone: '555-0100' } }),
    quoteId,
    deps,
  )
  expect(several.response.status).toBe(400)
  expect((await several.response.json()).fields).toEqual({ kind: 'required', phone: 'phone', photos: 'photosMin' })

  const notJson = await handleSubmitQuote(submitReq('not json'), quoteId, deps)
  expect(notJson.response.status).toBe(400)
  expect((await notJson.response.json()).error).toBe('invalid')
  expect(await status(quoteId)).toBe('uploading')
})

test('uploaded files not in the manifest are deleted', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(2)
  // Photo 0 without its thumbnail, and not photo 1 at all: the customer removed it.
  const photos = manifest(uploads.slice(0, 1)).map((p) => ({ ...p, thumb: false }))
  const res = await handleSubmitQuote(submitReq({ submitToken, photos }), quoteId, deps)
  expect(res.response.status).toBe(200)
  await res.afterSend!()
  expect(await status(quoteId)).toBe('notified')
  expect(await listUploaded(db, quoteId)).toEqual(new Set(['0.jpg']))
  expect(await photoRows(quoteId)).toEqual([
    { n: 0, path: `quotes/${quoteId}/0.jpg`, thumb_path: null, width: 1, height: 1, bytes: JPEG.length },
  ])
})

test('business account with no photos', async () => {
  const { quoteId, submitToken } = await startAndUpload(0, 'business_account')
  const res = await handleSubmitQuote(submitReq({ form: 'business_account', submitToken, photos: [] }), quoteId, deps)
  expect(res.response.status).toBe(200)
  await res.afterSend!()
  expect(memory.sent.map((e) => e.to)).toEqual([deps.ownerEmail, 'pat@example.com'])
  expect(await getQuote(db, quoteId)).toMatchObject({
    status: 'notified',
    kind: 'business_account',
    company: 'Acme Remodeling',
    name: 'Pat Kim',
    phone: '+15555550100',
    email: 'pat@example.com',
    siteCount: 3,
    sites: 'Three job sites in San Jose',
    frequency: 'weekly',
    description: 'Drywall and wood',
    address: null,
    notes: null,
    zip: null,
    contactPref: null,
  })
  expect(await photoRows(quoteId)).toEqual([])
})

test('form must match the kind the request started with', async () => {
  const home = await startAndUpload(0)
  const asBusiness = await handleSubmitQuote(submitReq({ form: 'business_account', submitToken: home.submitToken, photos: [] }), home.quoteId, deps)
  expect(asBusiness.response.status).toBe(400)
  expect((await asBusiness.response.json()).error).toBe('invalid')

  const business = await startAndUpload(1, 'business_account')
  const asQuote = await handleSubmitQuote(
    submitReq({ form: 'quote', submitToken: business.submitToken, photos: manifest(business.uploads) }),
    business.quoteId,
    deps,
  )
  expect(asQuote.response.status).toBe(400)
  expect((await asQuote.response.json()).error).toBe('invalid')
  expect(await status(home.quoteId)).toBe('uploading')
  expect(await status(business.quoteId)).toBe('uploading')
})

test('photo numbers must be reserved and unique, else 400', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const [entry] = manifest(uploads)
  // 1 was never reserved (one slot); 30 is past any request's slots; 0 twice is a duplicate.
  // -1, 1.5, 1000 and "1" fail the schema itself; the body is the same.
  const bad = [
    [{ ...entry, n: 1 }],
    [entry, { ...entry, n: 30 }],
    [entry, entry],
    ...[-1, 1.5, 1000, '1'].map((n) => [{ ...entry, n }]),
    [entry, { ...entry, n: -1, ext: 'svg' }],
  ]
  for (const photos of bad) {
    const res = await handleSubmitQuote(submitReq({ submitToken, photos }), quoteId, deps)
    expect(res.response.status, JSON.stringify(photos)).toBe(400)
    expect(await res.response.json(), JSON.stringify(photos)).toEqual({ error: 'invalid', fields: { photos: 'required' } })
  }
  expect(await status(quoteId)).toBe('uploading')
  expect(await listUploaded(db, quoteId)).toEqual(new Set(['0.jpg', '0-thumb.jpg']))
})

test('an uppercase id in the URL finds the request; paths use its stored id', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const res = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId.toUpperCase(), deps)
  expect(res.response.status).toBe(200)
  await res.afterSend!()
  expect(await status(quoteId)).toBe('notified')
  expect((await photoRows(quoteId)).map((p) => [p.path, p.thumb_path])).toEqual([
    [`quotes/${quoteId}/0.jpg`, `quotes/${quoteId}/0-thumb.jpg`],
  ])
})

test('afterSend never rejects, and logs no customer data', async () => {
  let broken = false
  const failing = testDeps({
    email: memory,
    now: () => {
      if (broken) throw new Error('lan@example.com clock broke')
      return new Date()
    },
  })
  const { quoteId, submitToken, uploads } = await startAndUpload(1)
  const { response, afterSend } = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, failing)
  // The send below fails before it touches the row, which stays `new`.
  await quarantine(quoteId)
  expect(response.status).toBe(200)
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    broken = true
    await expect(afterSend!()).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalledWith('notifyQuote failed', quoteId, 'Error')
    expect(JSON.stringify(logged.mock.calls)).not.toContain('lan@example.com')
  } finally {
    logged.mockRestore()
  }
  expect(memory.tried).toHaveLength(0)
  expect(await status(quoteId)).toBe('new')
})

test('a submit that loses a race removes nothing; the winner keeps every photo', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(2)
  // The winner submits both photos. It runs between the loser's storage listing and the
  // loser's submit_quote call, so both saw 0 and 1 in storage.
  let winner: SubmitResult | null = null
  const racing = testDeps({
    email: memory,
    db: dbWith({
      rpc: (fn: string, args: object) => ({
        throwOnError: async () => {
          if (fn === 'submit_quote' && !winner)
            winner = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, deps)
          return db.rpc(fn, args).throwOnError()
        },
      }),
    }),
  })
  // The loser submits only photo 0.
  const loser = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads.slice(0, 1)) }), quoteId, racing)
  const won = winner as SubmitResult | null
  expect(won?.response.status).toBe(200)
  await won!.afterSend!()
  expect(memory.sent).toHaveLength(2)

  expect(loser.response.status).toBe(200)
  expect(await loser.response.json()).toEqual({ ok: true })
  expect(loser.afterSend).toBeNull()
  expect(await listUploaded(db, quoteId)).toEqual(new Set(['0.jpg', '0-thumb.jpg', '1.jpg', '1-thumb.jpg']))
  expect((await photoRows(quoteId)).map((p) => p.n)).toEqual([0, 1])
  expect(await status(quoteId)).toBe('notified')
})

test('a storage error while removing leftovers still saves and sends', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(2)
  type Bucket = ReturnType<typeof db.storage.from>
  const real = () => db.storage.from(BUCKET)
  const failing = testDeps({
    email: memory,
    db: dbWith({
      storage: {
        from: () => ({
          list: (...a: Parameters<Bucket['list']>) => real().list(...a),
          createSignedUrl: (...a: Parameters<Bucket['createSignedUrl']>) => real().createSignedUrl(...a),
          remove: async () => ({ data: null, error: { message: 'storage down at quotes/x' } }),
        }),
      },
    }),
  })
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  let res: SubmitResult
  try {
    res = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads.slice(0, 1)) }), quoteId, failing)
    expect(logged).toHaveBeenCalledWith('orphan removal failed', quoteId, 'Error')
    expect(JSON.stringify(logged.mock.calls)).not.toContain('storage down')
  } finally {
    logged.mockRestore()
  }
  expect(res.response.status).toBe(200)
  await res.afterSend!()
  expect(memory.sent).toHaveLength(2)
  expect(await status(quoteId)).toBe('notified')
  // The leftover photo is still there; the request's folder goes with the daily cleanup.
  expect(await listUploaded(db, quoteId)).toEqual(new Set(['0.jpg', '0-thumb.jpg', '1.jpg', '1-thumb.jpg']))
})
