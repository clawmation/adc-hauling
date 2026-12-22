import en from '@/i18n/dictionaries/en.json'
import es from '@/i18n/dictionaries/es.json'
import vi from '@/i18n/dictionaries/vi.json'
import { renderCustomerEmail } from '@/lib/server/email/customer-email'
import { escapeHtml, oneLine } from '@/lib/server/email/escape'
import { renderOwnerEmail } from '@/lib/server/email/owner-email'
import type { QuoteRow } from '@/lib/server/quotes-repo'

const quote: QuoteRow = {
  id: '6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f',
  createdAt: '2026-12-21T17:00:00.000Z',
  submittedAt: '2026-12-21T17:05:00.000Z',
  locale: 'en',
  kind: 'home',
  status: 'new',
  submitTokenHash: 'hash',
  photoSlots: 2,
  name: 'Lan Nguyen',
  phone: '+15555550100',
  email: 'lan@example.com',
  contactPref: 'text',
  zip: '02134',
  address: '12 Main St',
  preferredDate: '2026-12-26',
  description: 'Old couch and a mattress',
  company: null,
  siteCount: null,
  sites: null,
  frequency: null,
  notes: null,
  notifyAttempts: 1,
  lastError: null,
  notifiedAt: null,
  ipHash: null,
  ownerNotifiedAt: null,
  customerNotifiedAt: null,
  lastAttemptAt: null,
  failureReportedAt: null,
  isDemo: false,
  companyId: null,
}
const o = { from: 'ADC Hauling <quotes@example.com>', to: 'owner@example.com' }
const o2 = {
  from: 'ADC Hauling <quotes@example.com>',
  replyTo: 'owner@example.com',
  phone: { display: '(555) 555-0100', tel: '+15555550100' },
}
const photos = [
  { n: 0, fullUrl: 'https://s/0.jpg', thumbUrl: 'https://s/0-thumb.jpg' },
  { n: 1, fullUrl: 'https://s/1.heic', thumbUrl: null },
]

test('escapeHtml escapes the five HTML characters, oneLine drops line breaks', () => {
  expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;')
  expect(oneLine('Lan\r\nBcc: someone@example.com\nx')).toBe('Lan Bcc: someone@example.com x')
})

test('owner email: language line, reply-to, inline thumbs, links, escaping', () => {
  const e = renderOwnerEmail({ ...quote, locale: 'vi', name: '<b>Lan</b>', email: 'lan@example.com' }, photos, o)
  expect(e.text).toContain('Language: Vietnamese')
  expect(e.html).toContain('Language: Vietnamese')
  expect(e.replyTo).toBe('lan@example.com')
  expect(e).toMatchObject({ to: o.to, from: o.from })
  expect(e.html).toContain('cid:photo-0')
  expect(e.html).toContain('href="https://s/0.jpg"')
  expect(e.html).toContain('href="https://s/1.heic"')
  expect(e.html).toMatch(/<a [^>]*href="https:\/\/s\/1\.heic"[^>]*>Photo 2 \(open\)<\/a>/)
  expect(e.text).toContain('Photo 2: https://s/1.heic')
  expect(e.attachments).toEqual([{ path: 'https://s/0-thumb.jpg', filename: 'photo-1.jpg', contentId: 'photo-0' }])
  expect(e.html).not.toContain('<b>Lan</b>')
  expect(e.html).toContain('&lt;b&gt;Lan&lt;/b&gt;')
  expect(e.idempotencyKey).toBe(`quote-owner/${quote.id}/1`)
  expect(e.subject).toBe(`Quote request: Home, ${quote.zip}, <b>Lan</b>`)
})

test('owner email lists the fields in order, phone as a tel: link, English language line', () => {
  const e = renderOwnerEmail(quote, [], o)
  expect(e.text).toContain('Language: English')
  const order = [
    'Type: Home',
    'Name: Lan Nguyen',
    'Phone: (555) 555-0100',
    'Email: lan@example.com',
    'Best way to reach: Text',
    'ZIP: 02134',
    'Address: 12 Main St',
    'Preferred date: Sat, Dec 26, 2026',
    'Description: Old couch and a mattress',
  ]
  const at = order.map((line) => e.text.indexOf(line))
  expect(at.every((i) => i >= 0)).toBe(true)
  expect([...at].sort((a, b) => a - b)).toEqual(at)
  expect(e.html).toContain('href="tel:+15555550100"')
  expect(e.html).toContain('href="mailto:lan@example.com"')
  expect(e.attachments).toBeUndefined()
})

test('owner email subject and fields for a business account', () => {
  const e = renderOwnerEmail(
    {
      ...quote,
      kind: 'business_account',
      email: null,
      zip: null,
      contactPref: null,
      company: 'Test Co',
      siteCount: 3,
      sites: 'Main St\nElm St',
      frequency: 'every_two_weeks',
      notes: 'Back gate',
    },
    [],
    o,
  )
  expect(e.subject).toBe('Business account: Test Co, Lan Nguyen')
  expect(e.replyTo).toBeUndefined()
  for (const line of ['Type: Business account', 'Company: Test Co', 'Number of sites: 3', 'How often: Every two weeks', 'Notes: Back gate'])
    expect(e.text).toContain(line)
  expect(e.text).not.toContain('ZIP:')
  // the material is stored as the description, and labelled as what it is
  expect(e.text).toContain('Material: Old couch and a mattress')
  expect(e.text).not.toContain('Description:')
  expect(e.html).toContain('>Material</th>')
  expect(e.text.indexOf('Material:')).toBeLessThan(e.text.indexOf('Company:'))
  expect(e.html).toContain('Main St<br>Elm St')
})

test('idempotency keys name the claimed attempt', () => {
  expect(renderOwnerEmail({ ...quote, notifyAttempts: 3 }, [], o).idempotencyKey).toBe(`quote-owner/${quote.id}/3`)
  expect(renderCustomerEmail({ ...quote, notifyAttempts: 3 }, en.email, o2)!.idempotencyKey).toBe(`quote-customer/${quote.id}/3`)
})

test('owner email subject for a business job', () => {
  expect(renderOwnerEmail({ ...quote, kind: 'business' }, [], o).subject).toBe('Quote request: Business, 02134, Lan Nguyen')
})

test('customer values are escaped everywhere in the owner email HTML', () => {
  const nasty = `<img src=x onerror="alert('1')"> & co`
  const e = renderOwnerEmail(
    { ...quote, name: nasty, address: nasty, description: nasty, notes: nasty, company: nasty, sites: nasty },
    photos,
    o,
  )
  expect(e.html).not.toContain('<img src=x')
  expect(e.html).not.toContain(`onerror="`)
  expect(e.html).toContain('&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt; &amp; co')
})

test('only a plain phone number or address becomes a tel: or mailto: link', () => {
  const e = renderOwnerEmail({ ...quote, phone: '555-0100 x2', email: 'lan@example.com?subject=Hi&body=x' }, [], o)
  expect(e.html).not.toContain('tel:')
  expect(e.html).not.toContain('mailto:')
  expect(e.text).toContain('Email: lan@example.com?subject=Hi&body=x')
})

test('a line break in a customer value never reaches a header', () => {
  const e = renderOwnerEmail(
    { ...quote, name: 'Lan\r\nBcc: someone@example.com', email: 'lan@example.com\r\nBcc: x@example.com' },
    [],
    o,
  )
  expect(e.subject).toBe('Quote request: Home, 02134, Lan Bcc: someone@example.com')
  expect(e.replyTo).not.toMatch(/[\r\n]/)
  const c = renderCustomerEmail({ ...quote, email: 'lan@example.com\nBcc: x@example.com' }, en.email, o2)!
  expect(c.to).not.toMatch(/[\r\n]/)
  expect(c.subject).not.toMatch(/[\r\n]/)
})

test('customer email in Vietnamese, none without an address', () => {
  expect(renderCustomerEmail({ ...quote, email: null }, vi.email, o2)).toBeNull()
  const e = renderCustomerEmail({ ...quote, locale: 'vi' }, vi.email, o2)!
  expect(e.subject).toBe(vi.email.subject)
  expect(e.text).toContain(o2.phone.display)
  expect(e.idempotencyKey).toBe(`quote-customer/${quote.id}/1`)
  expect(e).toMatchObject({ to: 'lan@example.com', from: o2.from, replyTo: o2.replyTo })
  expect(e.html).toContain('<html lang="vi">')
  for (const s of [vi.email.greeting, vi.email.received, vi.email.next, vi.email.signoff]) {
    expect(e.text).toContain(s)
    expect(e.html).toContain(escapeHtml(s))
  }
  expect(e.text).toContain(vi.email.reach.replace('{phone}', o2.phone.display))
  // the link keeps the +1, so it dials from anywhere
  expect(e.html).toContain('href="tel:+15555550100"')
  expect(e.html).toContain('>(555) 555-0100</a>')
  expect(e.attachments).toBeUndefined()
})

test('customer email in English', () => {
  const e = renderCustomerEmail(quote, en.email, o2)!
  expect(e.subject).toBe(en.email.subject)
  expect(e.html).toContain('<html lang="en">')
  expect(e.text).toContain(en.email.reach.replace('{phone}', o2.phone.display))
})

test('both dictionaries put the phone number in the reach sentence', () => {
  for (const t of [en.email, es.email, vi.email]) expect(t.reach).toContain('{phone}')
})

test('a Spanish request: Spanish to the customer, labeled Spanish for the owner', () => {
  const q = { ...quote, locale: 'es' as const, email: 'ana@example.com' }
  const e = renderCustomerEmail(q, es.email, o2)!
  expect(e.subject).toBe(es.email.subject)
  expect(e.html).toContain('<html lang="es">')
  expect(e.text).toContain(es.email.next)
  expect(renderOwnerEmail(q, [], o).text).toContain('Language: Spanish')
})
