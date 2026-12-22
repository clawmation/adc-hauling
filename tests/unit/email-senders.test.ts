import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { createEmailSender } from '@/lib/server/email'
import { createOutboxSender } from '@/lib/server/email/outbox-sender'
import { createResendSender, type ResendEmails } from '@/lib/server/email/resend-sender'
import type { OutgoingEmail } from '@/lib/server/email/types'

// Nothing here reaches Resend: the client is a fake, or fetch is stubbed and the base URL
// points at a closed local port, and every key is a made-up string.
const FAKE_KEY = 're_unit_test_not_a_key'

const email: OutgoingEmail = {
  to: 'lan@example.com',
  from: 'ADC Hauling <quotes@example.com>',
  replyTo: 'owner@example.com',
  subject: 'Subject',
  html: '<p>Hi</p>',
  text: 'Hi',
  attachments: [{ path: 'https://s/0-thumb.jpg', filename: 'photo-1.jpg', contentId: 'photo-0' }],
  idempotencyKey: 'quote-owner/6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f',
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const fakeClient = (send: ResendEmails['send']): ResendEmails => ({ send })
const sent = { data: { id: 'email-id' }, error: null, headers: null }

test('resend sender passes the email and its idempotency key', async () => {
  const calls: unknown[][] = []
  const sender = createResendSender(FAKE_KEY, fakeClient(async (...args) => (calls.push(args), sent)))
  expect(await sender.send(email)).toEqual({ ok: true })
  expect(calls).toEqual([
    [
      {
        from: email.from,
        to: email.to,
        replyTo: email.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        attachments: email.attachments,
      },
      { idempotencyKey: email.idempotencyKey },
    ],
  ])
})

test('resend sender reports an error response and a thrown error as a failed send', async () => {
  const errorResponse = {
    data: null,
    error: { name: 'rate_limit_exceeded' as const, message: 'Too many requests', statusCode: 429 },
    headers: null,
  }
  expect(await createResendSender(FAKE_KEY, fakeClient(async () => errorResponse)).send(email)).toEqual({
    ok: false,
    error: 'Too many requests',
  })
  const throws = fakeClient(async () => {
    throw new Error('socket hang up')
  })
  expect(await createResendSender(FAKE_KEY, throws).send(email)).toEqual({ ok: false, error: 'socket hang up' })
})

test('resend sender counts a key Resend already accepted with another body as sent', async () => {
  // A retry re-signs the photo links, so the owner email's body differs from the one sent
  // before under the same key. Resend stores a key only for a request that succeeded.
  const replay = (name: 'invalid_idempotent_request' | 'concurrent_idempotent_requests') =>
    fakeClient(async () => ({ data: null, error: { name, message: `${name} message`, statusCode: 409 }, headers: null }))
  expect(await createResendSender(FAKE_KEY, replay('invalid_idempotent_request')).send(email)).toEqual({ ok: true })
  // the first send with this key is still running: try again later
  expect(await createResendSender(FAKE_KEY, replay('concurrent_idempotent_requests')).send(email)).toEqual({
    ok: false,
    error: 'concurrent_idempotent_requests message',
  })
})

test('the real Resend client sends the idempotency key as a header and inline attachments by content id', async () => {
  vi.stubEnv('RESEND_BASE_URL', 'http://127.0.0.1:9')
  const requests: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init })
    return Response.json({ id: 'email-id' })
  })
  expect(await createResendSender(FAKE_KEY).send(email)).toEqual({ ok: true })
  expect(requests).toHaveLength(1)
  const [{ url, init }] = requests
  expect(url).toBe('http://127.0.0.1:9/emails')
  expect(new Headers(init.headers).get('Idempotency-Key')).toBe(email.idempotencyKey)
  const body = JSON.parse(String(init.body))
  expect(body).toMatchObject({ to: email.to, reply_to: email.replyTo, subject: email.subject })
  expect(body.attachments).toEqual([{ path: 'https://s/0-thumb.jpg', filename: 'photo-1.jpg', content_id: 'photo-0' }])
})

test('outbox sender writes each email as a JSON file named by time and key', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'outbox-'))
  try {
    expect(await createOutboxSender(path.join(dir, 'new')).send(email)).toEqual({ ok: true })
    const files = await readdir(path.join(dir, 'new'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^\d{13}-quote-owner_6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f\.json$/)
    expect(JSON.parse(await readFile(path.join(dir, 'new', files[0]), 'utf8'))).toEqual(email)
  } finally {
    await rm(dir, { recursive: true })
  }
})

test('outbox sender reports a write it cannot make as a failed send', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'outbox-'))
  try {
    const file = path.join(dir, 'not-a-folder')
    await writeFile(file, '')
    expect(await createOutboxSender(path.join(file, 'outbox')).send(email)).toEqual({
      ok: false,
      error: expect.stringContaining('ENOTDIR'),
    })
  } finally {
    await rm(dir, { recursive: true })
  }
})

test('createEmailSender uses Resend only when EMAIL_TRANSPORT is resend, and then needs a key', async () => {
  vi.stubEnv('RESEND_BASE_URL', 'http://127.0.0.1:9')
  vi.stubEnv('EMAIL_TRANSPORT', 'resend')
  vi.stubEnv('RESEND_API_KEY', '')
  expect(() => createEmailSender()).toThrow('Missing environment variable RESEND_API_KEY')

  vi.stubEnv('RESEND_API_KEY', FAKE_KEY)
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => (urls.push(url), Response.json({ id: 'email-id' })))
  expect(await createEmailSender().send(email)).toEqual({ ok: true })
  expect(urls).toEqual(['http://127.0.0.1:9/emails'])
})

test('createEmailSender writes to .outbox for any other transport', async () => {
  vi.stubEnv('EMAIL_TRANSPORT', 'outbox')
  vi.stubEnv('RESEND_API_KEY', '')
  const fetches = vi.fn()
  vi.stubGlobal('fetch', fetches)
  const key = `unit-${Date.now()}-${Math.random().toString(16).slice(2)}`
  expect(await createEmailSender().send({ ...email, idempotencyKey: key })).toEqual({ ok: true })
  expect(fetches).not.toHaveBeenCalled()
  const written = (await readdir('.outbox')).filter((f) => f.endsWith(`-${key}.json`))
  expect(written).toHaveLength(1)
  await rm(path.join('.outbox', written[0]))
})
