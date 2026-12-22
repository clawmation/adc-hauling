import viText from '@/i18n/dictionaries/vi.json'
import type { Locale } from '@/i18n/locales'
import type { Deps } from '@/lib/server/deps'
import { escapeHtml } from '@/lib/server/email/escape'
import { PHOTO_LINK_SECONDS, notifyQuote } from '@/lib/server/notify'
import { BUCKET, createUploadTargets, photoPath } from '@/lib/server/photo-storage'
import {
  claimForNotify,
  getQuote,
  markNotified,
  reservePhotoSlots,
  submitQuote,
  type PhotoRecord,
  type SubmitColumns,
} from '@/lib/server/quotes-repo'
import { anon, db, newQuote } from '../helpers/db'
import { testDeps } from '../helpers/deps'
import { createMemorySender, type MemorySender } from '../helpers/memory-sender'

// Submitted far in the future, so a row left behind by an interrupted run is never due
// for the notify cron. Every row here comes from newQuote: it carries the run's marker
// and is deleted, with its photo folder, after each test.
const later = new Date('2999-01-01T00:00:00Z')

const columns: SubmitColumns = {
  name: 'Test Lan',
  phone: '+15555550100',
  email: 'lan@example.com',
  contactPref: 'text',
  zip: '02134',
  preferredDate: '2026-12-26',
  description: 'Old couch',
}

const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
)

/** A `new` request with real uploaded photos, one per entry in `thumbs` (true: it has a thumbnail). */
async function submittedQuote(
  over: SubmitColumns = {},
  opts: { locale?: Locale; thumbs?: boolean[] } = {},
): Promise<string> {
  const id = await newQuote({ locale: opts.locale ?? 'en' })
  const thumbs = opts.thumbs ?? []
  const photos: PhotoRecord[] = []
  if (thumbs.length > 0) {
    const slots = await reservePhotoSlots(db, id, thumbs.length)
    const targets = await createUploadTargets(db, id, slots.map((n, i) => ({ n, ext: 'jpg' as const, thumb: thumbs[i] })))
    const bucket = anon.storage.from(BUCKET)
    for (const t of targets) {
      const uploads = [[t.path, t.token], [t.thumbPath, t.thumbToken]] as const
      for (const [path, token] of uploads) {
        if (path && token)
          expect((await bucket.uploadToSignedUrl(path, token, JPEG, { contentType: 'image/jpeg' })).error).toBeNull()
      }
      photos.push({ n: t.n, path: t.path, thumbPath: t.thumbPath, width: 1, height: 1, bytes: JPEG.length })
    }
  }
  expect(await submitQuote(db, id, { ...columns, ...over }, photos, later)).toBe(true)
  return id
}

/** The full-size photo links in an owner email's text, in order. */
const photoLinks = (text: string) => [...text.matchAll(/^Photo \d+: (\S+)$/gm)].map((m) => m[1])

const MINUTE = 60_000

/** Deps with this sender and a clock the test moves; `tick()` moves it past the claim lease. */
function clocked(email: Deps['email']) {
  let now = Date.now()
  const deps = testDeps({ email, now: () => new Date(now) })
  return { deps, tick: () => void (now += 5 * MINUTE) }
}

const keys = (sender: MemorySender, which: 'tried' | 'sent' = 'tried') => sender[which].map((e) => e.idempotencyKey)

test('while email is off, the request stays new and no attempt is counted', async () => {
  const id = await submittedQuote()
  expect(await notifyQuote(id, testDeps({ email: null }))).toBe('skipped')
  expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 0 })
})

test('notified after both emails send', async () => {
  const sender = createMemorySender()
  const { deps } = clocked(sender)
  const id = await submittedQuote({}, { locale: 'vi', thumbs: [true, false] })

  expect(await notifyQuote(id, deps)).toBe('notified')
  expect(keys(sender, 'sent')).toEqual([`quote-owner/${id}/1`, `quote-customer/${id}/1`])
  const [owner, customer] = sender.sent

  expect(owner).toMatchObject({ to: deps.ownerEmail, from: deps.emailFrom, replyTo: 'lan@example.com' })
  expect(owner.text).toContain('Language: Vietnamese')
  const links = photoLinks(owner.text)
  expect(links).toHaveLength(2)
  expect(links[0]).toContain(`/quotes/${id}/0.jpg?`)
  expect(links[1]).toContain(`/quotes/${id}/1.jpg?`)
  expect(owner.attachments).toEqual([{ path: expect.stringContaining(`/quotes/${id}/0-thumb.jpg?`), filename: 'photo-1.jpg', contentId: 'photo-0' }])
  // the photo with no thumbnail is an "open" link to its full-size file
  expect(owner.html).toContain(`href="${escapeHtml(links[1])}"`)
  expect(owner.html).toContain('Photo 2 (open)')
  // every signed link opens its file, and the full-size links last PHOTO_LINK_SECONDS
  for (const url of [...links, owner.attachments![0].path]) {
    const res = await fetch(url)
    expect(res.status).toBe(200)
    expect(Buffer.from(await res.arrayBuffer()).equals(JPEG)).toBe(true)
  }
  const token = new URL(links[0]).searchParams.get('token')!
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
  expect(claims.exp - claims.iat).toBe(PHOTO_LINK_SECONDS)

  expect(customer).toMatchObject({
    to: 'lan@example.com',
    from: deps.emailFrom,
    replyTo: deps.ownerEmail,
    subject: viText.email.subject,
  })
  const row = (await getQuote(db, id))!
  expect(row).toMatchObject({ status: 'notified', notifyAttempts: 1, lastError: null })
  for (const at of [row.notifiedAt, row.ownerNotifiedAt, row.customerNotifiedAt]) expect(at).not.toBeNull()
})

test('only owner email when no customer email', async () => {
  const sender = createMemorySender()
  const id = await submittedQuote({ email: null }, { thumbs: [true] })
  expect(await notifyQuote(id, clocked(sender).deps)).toBe('notified')
  expect(keys(sender)).toEqual([`quote-owner/${id}/1`])
  expect(sender.sent[0].replyTo).toBeUndefined()
  expect(sender.sent[0].text).toContain('Language: English')
  const row = (await getQuote(db, id))!
  expect(row).toMatchObject({ status: 'notified', notifyAttempts: 1, customerNotifiedAt: null })
  expect(row.ownerNotifiedAt).not.toBeNull()
})

test('failure keeps it new, fifth failure marks failed', async () => {
  const sender = createMemorySender({ failWith: 'smtp down' })
  const { deps, tick } = clocked(sender)
  const id = await submittedQuote()

  expect(await notifyQuote(id, deps)).toBe('retry')
  expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 1, lastError: 'owner_email: smtp down' })
  const results = []
  for (let i = 2; i <= 5; i++) {
    tick()
    results.push(await notifyQuote(id, deps))
  }
  expect(results).toEqual(['retry', 'retry', 'retry', 'failed'])
  expect(await getQuote(db, id)).toMatchObject({
    status: 'failed',
    notifyAttempts: 5,
    lastError: 'owner_email: smtp down',
    notifiedAt: null,
    ownerNotifiedAt: null,
  })
  // the customer is never emailed while the owner's email fails; each attempt has its own key
  expect(keys(sender)).toEqual([1, 2, 3, 4, 5].map((n) => `quote-owner/${id}/${n}`))
  tick()
  expect(await notifyQuote(id, deps)).toBe('skipped')
  expect(sender.tried).toHaveLength(5)
})

test('owner sent and customer failed: the retry sends only the customer email', async () => {
  // The error names the customer's address; last_error must not keep it.
  const sender = createMemorySender({
    failWith: (e) => (e.idempotencyKey.startsWith('quote-customer/') ? `Mailbox ${e.to} is full` : null),
  })
  const { deps, tick } = clocked(sender)
  const id = await submittedQuote()

  expect(await notifyQuote(id, deps)).toBe('retry')
  const afterFirst = (await getQuote(db, id))!
  expect(afterFirst).toMatchObject({
    status: 'new',
    notifyAttempts: 1,
    customerNotifiedAt: null,
    lastError: 'customer_email: Mailbox [email] is full',
  })
  expect(afterFirst.ownerNotifiedAt).not.toBeNull()

  sender.failWith = null
  tick()
  expect(await notifyQuote(id, deps)).toBe('notified')
  expect(keys(sender)).toEqual([`quote-owner/${id}/1`, `quote-customer/${id}/1`, `quote-customer/${id}/2`])
  expect(keys(sender, 'sent').filter((k) => k.startsWith('quote-owner/'))).toHaveLength(1)
  const row = (await getQuote(db, id))!
  expect(row).toMatchObject({ status: 'notified', notifyAttempts: 2, ownerNotifiedAt: afterFirst.ownerNotifiedAt })
  expect(row.customerNotifiedAt).not.toBeNull()
})

test('owner failed: the retry sends both', async () => {
  const sender = createMemorySender({ failWith: 'smtp down' })
  const { deps, tick } = clocked(sender)
  const id = await submittedQuote()

  expect(await notifyQuote(id, deps)).toBe('retry')
  sender.failWith = null
  tick()
  expect(await notifyQuote(id, deps)).toBe('notified')
  expect(keys(sender)).toEqual([`quote-owner/${id}/1`, `quote-owner/${id}/2`, `quote-customer/${id}/2`])
  expect(keys(sender, 'sent')).toEqual([`quote-owner/${id}/2`, `quote-customer/${id}/2`])
  expect(await getQuote(db, id)).toMatchObject({ status: 'notified', notifyAttempts: 2 })
})

test('a request another sender claimed inside the lease is skipped', async () => {
  // e.g. after() is still sending when the cron reaches the same request
  const sender = createMemorySender()
  const { deps, tick } = clocked(sender)
  const id = await submittedQuote()
  expect(await claimForNotify(db, id, deps.now())).not.toBeNull()

  expect(await notifyQuote(id, deps)).toBe('skipped')
  expect(sender.tried).toHaveLength(0)
  expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 1 })
  tick()
  expect(await notifyQuote(id, deps)).toBe('notified')
  expect(keys(sender)).toEqual([`quote-owner/${id}/2`, `quote-customer/${id}/2`])
})

test('a photo that cannot be signed counts as a failed attempt and sends nothing', async () => {
  const sender = createMemorySender()
  const id = await newQuote()
  // the photo row names a file that was never uploaded
  const missing: PhotoRecord = { n: 0, path: photoPath(id, 0, 'jpg'), thumbPath: null, width: null, height: null, bytes: 1 }
  await submitQuote(db, id, columns, [missing], later)

  expect(await notifyQuote(id, clocked(sender).deps)).toBe('retry')
  expect(sender.tried).toHaveLength(0)
  const row = await getQuote(db, id)
  expect(row).toMatchObject({ status: 'new', notifyAttempts: 1, ownerNotifiedAt: null })
  expect(row!.lastError).toMatch(/^sign: /)
})

test('anything thrown after the claim is recorded as a code only', async () => {
  const throwing: Deps['email'] = {
    send: async () => {
      throw new Error('crashed while sending to lan@example.com')
    },
  }
  const id = await submittedQuote()
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await notifyQuote(id, clocked(throwing).deps)).toBe('retry')
    expect(logged.mock.calls).toEqual([['notify internal', id, 'Error']])
  } finally {
    logged.mockRestore()
  }
  expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 1, lastError: 'internal' })
})

test('skips rows that are not new', async () => {
  const sender = createMemorySender()
  const { deps } = clocked(sender)
  const notified = await submittedQuote()
  await markNotified(db, notified, later)
  const uploading = await newQuote()

  expect(await notifyQuote(notified, deps)).toBe('skipped')
  expect(await notifyQuote(uploading, deps)).toBe('skipped')
  expect(sender.tried).toHaveLength(0)
  expect(await getQuote(db, notified)).toMatchObject({ status: 'notified', notifyAttempts: 0 })
  expect(await getQuote(db, uploading)).toMatchObject({ status: 'uploading', notifyAttempts: 0 })
})
