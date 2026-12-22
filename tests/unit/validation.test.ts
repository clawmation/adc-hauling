import { describe, expect, test } from 'vitest'
import {
  MESSAGE_KEYS,
  businessAccountSchema,
  photoManifestEntrySchema,
  photoManifestSchema,
  photoRequestSchema,
  quoteFieldsSchema,
  jobSchema,
  detailsSchema,
  issuesToFieldErrors,
  localIsoDate,
  makeJobSchema,
  startRequestSchema,
  submitRequestSchema,
} from '@/lib/validation/quote'

const now = new Date('2026-12-22T04:30:00Z') // 8:30 pm Dec 21 in California
const parseJob = (input: unknown, at: Date = now) => makeJobSchema(() => at).safeParse(input)
const parseDetails = (input: unknown) => detailsSchema.safeParse(input)

const job = { description: 'Old couch and a mattress', zip: '95112', preferredDate: '' }
const details = { name: 'Sam Lee', phone: '(555) 555-0100', email: '', contactPref: 'call' }
const uuid = '3f2b8c1e-5a4d-4c6b-9e7f-1a2b3c4d5e6f'
const manifestEntry = { n: 1, ext: 'jpg', thumb: true, width: 2000, height: 1500, bytes: 400000 }
const quoteFields = { kind: 'home', ...job, ...details }
const business = {
  company: 'Acme Remodeling',
  name: 'Pat Kim',
  phone: '555-555-0100',
  email: 'pat@example.com',
  siteCount: 3,
  sites: 'Three job sites in San Jose',
  frequency: 'weekly',
  material: 'Drywall and wood',
  notes: '',
}

describe('job', () => {
  test('accepts today in a timezone behind UTC', () => {
    expect(parseJob({ ...job, preferredDate: '2026-12-21' }).success).toBe(true)
  })
  test('rejects a date two days back', () => {
    const r = parseJob({ ...job, preferredDate: '2026-12-20' })
    expect(r.success).toBe(false)
    expect(issuesToFieldErrors(r.error!)).toEqual({ preferredDate: 'date' })
  })
  test('date is optional and empty counts as not given', () => {
    expect(parseJob({ ...job, preferredDate: '' }).data?.preferredDate).toBeUndefined()
    expect(parseJob({ description: job.description, zip: job.zip }).success).toBe(true)
  })
  test('rejects a malformed or impossible date', () => {
    expect(parseJob({ ...job, preferredDate: 'tomorrow' }).success).toBe(false)
    expect(parseJob({ ...job, preferredDate: '2026-02-30' }).success).toBe(false)
  })
  test('zip keeps leading zero', () => {
    expect(parseJob({ ...job, zip: '02134' }).data?.zip).toBe('02134')
    expect(parseJob({ ...job, zip: '2134' }).success).toBe(false)
    expect(parseJob({ ...job, zip: '951123' }).success).toBe(false)
    expect(issuesToFieldErrors(parseJob({ ...job, zip: 'abcde' }).error!)).toEqual({ zip: 'zip' })
  })
  test('description counts characters, NFC', () => {
    const nfd = 'ệ'.normalize('NFD').repeat(500) // 1500 code points before NFC
    const ok = parseJob({ ...job, description: nfd })
    expect(ok.success).toBe(true)
    expect(ok.data?.description).toBe('ệ'.repeat(500))
    expect(parseJob({ ...job, description: 'a'.repeat(501) }).error?.issues[0].message).toBe('tooLong')
  })
  test('description is trimmed and optional', () => {
    expect(parseJob({ ...job, description: '  hi  ' }).data?.description).toBe('hi')
    expect(parseJob({ ...job, description: '   ' }).data?.description).toBe('')
  })
})

describe('details', () => {
  test('phone formats', () => {
    for (const p of ['(555) 555-0100', '555.555.0100', '+1 555 555 0100', '5555550100', '1-555-555-0100'])
      expect(parseDetails({ ...details, phone: p }).data?.phone).toBe('+15555550100')
    expect(parseDetails({ ...details, phone: '555-0100' }).success).toBe(false)
    expect(parseDetails({ ...details, phone: '25555550100' }).success).toBe(false)
    expect(issuesToFieldErrors(parseDetails({ ...details, phone: 'call me' }).error!)).toEqual({
      phone: 'phone',
    })
  })
  test('name and phone are required', () => {
    const r = parseDetails({ ...details, name: ' ', phone: ' ' })
    expect(issuesToFieldErrors(r.error!)).toEqual({ name: 'required', phone: 'phone' })
  })
  test('empty email is stored as null', () => {
    expect(parseDetails({ ...details, email: '' }).data?.email).toBeNull()
  })
  test('a given email must be valid', () => {
    expect(issuesToFieldErrors(parseDetails({ ...details, email: 'nope' }).error!)).toEqual({
      email: 'email',
    })
    expect(parseDetails({ ...details, email: 'sam@example.com' }).data?.email).toBe('sam@example.com')
  })
  test('email required when contact pref is email', () => {
    const r = parseDetails({ ...details, contactPref: 'email', email: '' })
    expect(issuesToFieldErrors(r.error!)).toEqual({ email: 'emailNeeded' })
    expect(parseDetails({ ...details, contactPref: 'email', email: 'a@b.co' }).success).toBe(true)
  })
})

describe('quote fields', () => {
  test('only the ZIP code, name and phone have to be typed', () => {
    const blank = { kind: 'home', contactPref: 'text', description: '', preferredDate: '', name: '', phone: '', email: '', address: '' }
    expect(quoteFieldsSchema.safeParse({ ...blank, zip: '95112', name: 'Sam', phone: '5555550100' }).success).toBe(true)
    expect(issuesToFieldErrors(quoteFieldsSchema.safeParse(blank).error!)).toEqual({ zip: 'zip', name: 'required', phone: 'phone' })
  })
  test('kind is home or business', () => {
    for (const kind of ['home', 'business']) expect(quoteFieldsSchema.safeParse({ ...quoteFields, kind }).data?.kind).toBe(kind)
    for (const kind of [undefined, 'business_account', 'office'])
      expect(issuesToFieldErrors(quoteFieldsSchema.safeParse({ ...quoteFields, kind }).error!)).toEqual({ kind: 'required' })
  })
  test('street address is optional, at most 200 characters', () => {
    expect(quoteFieldsSchema.safeParse(quoteFields).data?.address).toBe('')
    expect(quoteFieldsSchema.safeParse({ ...quoteFields, address: ' 12 Main St ' }).data?.address).toBe('12 Main St')
    expect(issuesToFieldErrors(quoteFieldsSchema.safeParse({ ...quoteFields, address: 'a'.repeat(201) }).error!)).toEqual({
      address: 'tooLong',
    })
  })
})

describe('business account', () => {
  test('accepts a valid account', () => {
    const r = businessAccountSchema.safeParse(business)
    expect(r.success).toBe(true)
    expect(r.data?.phone).toBe('+15555550100')
  })
  test('email is required', () => {
    const r = businessAccountSchema.safeParse({ ...business, email: '' })
    expect(issuesToFieldErrors(r.error!)).toEqual({ email: 'emailNeeded' })
  })
  test('site count is an integer from 1 to 50', () => {
    for (const n of [0, 51, 1.5])
      expect(issuesToFieldErrors(businessAccountSchema.safeParse({ ...business, siteCount: n }).error!)).toEqual({
        siteCount: 'siteCount',
      })
    expect(businessAccountSchema.safeParse({ ...business, siteCount: 50 }).success).toBe(true)
  })
  test('frequency must be a known value', () => {
    expect(businessAccountSchema.safeParse({ ...business, frequency: 'daily' }).success).toBe(false)
  })
  test('length limits', () => {
    expect(businessAccountSchema.safeParse({ ...business, sites: 'a'.repeat(1001) }).success).toBe(false)
    expect(businessAccountSchema.safeParse({ ...business, material: 'a'.repeat(301) }).success).toBe(false)
    expect(businessAccountSchema.safeParse({ ...business, company: 'a'.repeat(121) }).success).toBe(false)
  })
})

describe('requests', () => {
  const start = {
    action: 'start',
    form: 'quote',
    locale: 'en',
    website: '',
    photos: [{ ext: 'jpg', thumb: true }],
  }
  test('honeypot must be empty', () => {
    expect(startRequestSchema.safeParse(start).success).toBe(true)
    expect(startRequestSchema.safeParse({ ...start, website: 'x' }).success).toBe(false)
  })
  test('locale is en, es or vi', () => {
    for (const locale of ['es', 'vi']) expect(startRequestSchema.safeParse({ ...start, locale }).success).toBe(true)
    expect(startRequestSchema.safeParse({ ...start, locale: 'fr' }).success).toBe(false)
  })
  test('start allows 0 to 10 photos', () => {
    expect(startRequestSchema.safeParse({ ...start, photos: [] }).success).toBe(true)
    const eleven = Array.from({ length: 11 }, () => ({ ext: 'png', thumb: false }))
    expect(startRequestSchema.safeParse({ ...start, photos: eleven }).success).toBe(false)
  })
  test('photo requests carry no number: the server assigns them', () => {
    expect(photoRequestSchema.parse({ n: 7, ext: 'heic', thumb: false })).toEqual({ ext: 'heic', thumb: false })
    expect(photoRequestSchema.safeParse({ ext: 'svg', thumb: true }).success).toBe(false)
    expect(photoRequestSchema.safeParse({ ext: 'jpg' }).success).toBe(false)
    const parsed = startRequestSchema.parse({ ...start, photos: [{ n: 3, ext: 'jpg', thumb: true }] })
    expect(parsed.photos).toEqual([{ ext: 'jpg', thumb: true }])
  })
  test('more needs a quote id and at least one photo', () => {
    const more = { action: 'more', quoteId: uuid, submitToken: 'tok', photos: start.photos }
    expect(startRequestSchema.safeParse(more).success).toBe(true)
    expect(startRequestSchema.safeParse({ ...more, photos: [] }).success).toBe(false)
    expect(startRequestSchema.safeParse({ ...more, quoteId: 'nope' }).success).toBe(false)
  })
  test('honeypot must be empty and photos within limits', () => {
    const quote = { form: 'quote', submitToken: 'tok', fields: quoteFields, photos: [manifestEntry] }
    expect(submitRequestSchema.safeParse(quote).success).toBe(true)
    expect(submitRequestSchema.safeParse({ ...quote, photos: [] }).success).toBe(true)
    const eleven = Array.from({ length: 11 }, (_, i) => ({ ...manifestEntry, n: i + 1 }))
    const many = submitRequestSchema.safeParse({ ...quote, photos: eleven })
    expect(issuesToFieldErrors(many.error!)).toEqual({ photos: 'photosMax' })
    const biz = { form: 'business_account', submitToken: 'tok', fields: business, photos: [] }
    expect(submitRequestSchema.safeParse(biz).success).toBe(true)
  })
  test('manifest entry limits', () => {
    const quote = { form: 'quote', submitToken: 'tok', fields: quoteFields }
    const bad = { ...manifestEntry, bytes: 15728641 }
    expect(submitRequestSchema.safeParse({ ...quote, photos: [bad] }).success).toBe(false)
    expect(submitRequestSchema.safeParse({ ...quote, photos: [{ ...manifestEntry, ext: 'bmp' }] }).success).toBe(false)
    expect(
      submitRequestSchema.safeParse({ ...quote, photos: [{ ...manifestEntry, width: null, height: null, thumb: false }] }).success,
    ).toBe(true)
  })
  test('manifest photo numbers run from 0 to 29', () => {
    for (const n of [0, 29]) expect(photoManifestEntrySchema.safeParse({ ...manifestEntry, n }).success).toBe(true)
    for (const n of [-1, 1.5, 30, 1000, '1'])
      expect(photoManifestEntrySchema.safeParse({ ...manifestEntry, n }).success, String(n)).toBe(false)
  })
  test('field errors from a submit are keyed by joined path', () => {
    const r = submitRequestSchema.safeParse({
      form: 'quote',
      submitToken: 'tok',
      fields: { ...quoteFields, zip: '1' },
      photos: [manifestEntry],
    })
    expect(issuesToFieldErrors(r.error!)).toEqual({ 'fields.zip': 'zip' })
  })
})

describe('message keys', () => {
  const garbage: unknown[] = [
    undefined, null, 5, 'x', [], {},
    { action: 'nope' }, { form: 'nope' },
    { action: 'start', form: 5, locale: 5, website: 'x', photos: 'x' },
    { action: 'start', form: 'quote', locale: 'fr', website: 5, photos: [{ n: 'a', ext: 'bmp', thumb: 'y' }] },
    { action: 'more', quoteId: 'nope', submitToken: '', photos: [null] },
    { action: 'more', quoteId: 5, submitToken: 5, photos: [] },
    { form: 'quote', submitToken: '', fields: 'x', photos: 'x' },
    { form: 'quote', submitToken: 5, fields: { description: 5, zip: 5, preferredDate: 5, name: 5, phone: 5, email: 5, contactPref: 'phone' }, photos: [{ n: 'a', ext: 'bmp', thumb: 1, width: 'w', height: -1, bytes: 'b' }] },
    { form: 'business_account', submitToken: 'tok', fields: { company: 5, name: 5, phone: 5, email: 5, address: 5, siteCount: 'x', sites: 5, frequency: 'x', material: 5, notes: 5 }, photos: [{ n: 1.5, ext: 'jpg', thumb: true, width: 0, height: 1.5, bytes: 99999999 }] },
    { n: -1, ext: 5, thumb: 'x' },
    { description: 'a'.repeat(501), zip: 'x', preferredDate: 5, name: ' ', phone: 'x', email: 'x', contactPref: 'phone' },
  ]
  const schemas = {
    jobSchema, detailsSchema, quoteFieldsSchema, businessAccountSchema, photoRequestSchema,
    photoManifestSchema, startRequestSchema, submitRequestSchema,
  }
  for (const [name, schema] of Object.entries(schemas))
    test(`${name} only reports message keys`, () => {
      for (const g of garbage) {
        const r = schema.safeParse(g)
        for (const issue of r.error?.issues ?? []) expect(MESSAGE_KEYS.has(issue.message), `${name}: ${JSON.stringify(g)} -> ${issue.message}`).toBe(true)
      }
    })
  test('contactPref accepts text, call, email', () => {
    for (const c of ['text', 'call']) expect(parseDetails({ ...details, contactPref: c }).success).toBe(true)
    expect(parseDetails({ ...details, contactPref: 'phone' }).success).toBe(false)
  })
})

test('localIsoDate is the local calendar date, not the UTC one', () => {
  // Built from local parts, so it is 11:30 pm on Dec 21 wherever the test runs
  expect(localIsoDate(new Date(2026, 11, 21, 23, 30))).toBe('2026-12-21')
  expect(localIsoDate(new Date(2027, 0, 5, 0, 15))).toBe('2027-01-05')
})
