import { existsSync } from 'node:fs'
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
  idempotencyKey: 'quote-owner/6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f/1',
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

test('resend sender reports every 409 as a failed send', async () => {
  // A 409 says the key was used before, not that the email went out, so it is never counted as sent.
  for (const name of ['invalid_idempotent_request', 'concurrent_idempotent_requests'] as const) {
    const conflict = fakeClient(async () => ({
      data: null,
      error: { name, message: `${name} message`, statusCode: 409 },
      headers: null,
    }))
    expect(await createResendSender(FAKE_KEY, conflict).send(email)).toEqual({ ok: false, error: `${name} message` })
  }
})

test('resend sender gives up on a send that has not answered in 10 seconds', async () => {
  vi.useFakeTimers()
  try {
    const hangs = fakeClient(() => new Promise(() => {}))
    const settled = vi.fn()
    const send = createResendSender(FAKE_KEY, hangs).send(email).then(settled)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await send
    expect(settled).toHaveBeenCalledWith({ ok: false, error: 'timeout' })
    // a send that answers in time leaves no timer behind
    expect(await createResendSender(FAKE_KEY, fakeClient(async () => sent)).send(email)).toEqual({ ok: true })
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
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
    expect(files[0]).toMatch(/^\d{13}-quote-owner_6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f_1\.json$/)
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

/** Sets the transport settings for one case; an empty string means unset. */
function transportEnv(env: { EMAIL_TRANSPORT: string; VERCEL_ENV: string; RESEND_API_KEY?: string }) {
  vi.stubEnv('RESEND_BASE_URL', 'http://127.0.0.1:9')
  vi.stubEnv('EMAIL_TRANSPORT', env.EMAIL_TRANSPORT)
  vi.stubEnv('VERCEL_ENV', env.VERCEL_ENV)
  vi.stubEnv('RESEND_API_KEY', env.RESEND_API_KEY ?? '')
}

/** Sends one email and reports where it went, deleting any outbox file it wrote. */
async function sendsTo(): Promise<'resend' | 'outbox'> {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => (urls.push(url), Response.json({ id: 'email-id' })))
  const key = `unit-${Date.now()}-${Math.random().toString(16).slice(2)}`
  expect(await createEmailSender()!.send({ ...email, idempotencyKey: key })).toEqual({ ok: true })
  const written = existsSync('.outbox') ? (await readdir('.outbox')).filter((f) => f.endsWith(`-${key}.json`)) : []
  for (const f of written) await rm(path.join('.outbox', f))
  if (urls.length === 1 && urls[0] === 'http://127.0.0.1:9/emails' && written.length === 0) return 'resend'
  if (urls.length === 0 && written.length === 1) return 'outbox'
  throw new Error(`unexpected: ${urls.length} requests, ${written.length} outbox files`)
}

test('EMAIL_TRANSPORT=resend sends through Resend and needs a key, in any environment', async () => {
  for (const VERCEL_ENV of ['', 'preview', 'production']) {
    transportEnv({ EMAIL_TRANSPORT: 'resend', VERCEL_ENV })
    expect(() => createEmailSender()).toThrow('Missing environment variable RESEND_API_KEY')
    transportEnv({ EMAIL_TRANSPORT: 'resend', VERCEL_ENV, RESEND_API_KEY: FAKE_KEY })
    expect(await sendsTo()).toBe('resend')
  }
})

test('outside production, EMAIL_TRANSPORT=outbox or unset writes to .outbox', async () => {
  for (const VERCEL_ENV of ['', 'preview', 'development'])
    for (const EMAIL_TRANSPORT of ['outbox', '']) {
      transportEnv({ EMAIL_TRANSPORT, VERCEL_ENV, RESEND_API_KEY: FAKE_KEY })
      expect(await sendsTo()).toBe('outbox')
    }
})

test('a mistyped EMAIL_TRANSPORT is refused, naming the variable but not its value', () => {
  for (const EMAIL_TRANSPORT of ['Resend', 'resend ', ' outbox', 'smtp']) {
    transportEnv({ EMAIL_TRANSPORT, VERCEL_ENV: '', RESEND_API_KEY: FAKE_KEY })
    expect(() => createEmailSender()).toThrow(/^EMAIL_TRANSPORT must be resend or outbox$/)
  }
})

test('in production only EMAIL_TRANSPORT=resend is accepted', () => {
  for (const EMAIL_TRANSPORT of ['outbox', 'Resend']) {
    transportEnv({ EMAIL_TRANSPORT, VERCEL_ENV: 'production', RESEND_API_KEY: FAKE_KEY })
    expect(() => createEmailSender()).toThrow(/^EMAIL_TRANSPORT must be resend in production, or unset while email is off$/)
  }
})
