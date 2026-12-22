import { describe, expect, test } from 'vitest'
import { verifyTurnstile } from '@/lib/server/turnstile'

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

type Call = { url: string; method: string | undefined; form: Record<string, string> }

/** A fetch that records each call and answers with `reply`. Nothing reaches Cloudflare. */
function fakeFetch(reply: () => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const form = Object.fromEntries(new URLSearchParams(init?.body as URLSearchParams))
    calls.push({ url: String(input), method: init?.method, form })
    return reply()
  }
  return { calls, fetchFn: fetchFn as typeof fetch }
}

const json = (body: unknown, status = 200) => () => Response.json(body, { status })

describe('verifyTurnstile', () => {
  test('posts the secret, the token and the client IP as form data', async () => {
    const { calls, fetchFn } = fakeFetch(json({ success: true }))
    expect(await verifyTurnstile('tok', '203.0.113.9', 'sec', fetchFn)).toBe(true)
    expect(calls).toEqual([
      { url: SITEVERIFY, method: 'POST', form: { secret: 'sec', response: 'tok', remoteip: '203.0.113.9' } },
    ])
  })

  test('leaves out remoteip when the IP is unknown', async () => {
    const { calls, fetchFn } = fakeFetch(json({ success: true }))
    expect(await verifyTurnstile('tok', 'unknown', 'sec', fetchFn)).toBe(true)
    expect(calls[0].form).toEqual({ secret: 'sec', response: 'tok' })
  })

  test('false when Cloudflare says no', async () => {
    const { fetchFn } = fakeFetch(json({ success: false, 'error-codes': ['invalid-input-response'] }))
    expect(await verifyTurnstile('tok', '203.0.113.9', 'sec', fetchFn)).toBe(false)
  })

  test('false on a non-200 response, even one that claims success', async () => {
    for (const status of [201, 400, 500, 503]) {
      const { fetchFn } = fakeFetch(json({ success: true }, status))
      expect(await verifyTurnstile('tok', '203.0.113.9', 'sec', fetchFn), String(status)).toBe(false)
    }
  })

  test('false on a network error or a body that is not the expected JSON', async () => {
    const replies = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => new Response('<html>oops</html>', { status: 200 }),
      json({ success: 'true' }),
      json(null),
    ]
    for (const reply of replies) {
      const { fetchFn } = fakeFetch(reply)
      expect(await verifyTurnstile('tok', '203.0.113.9', 'sec', fetchFn)).toBe(false)
    }
  })

  test('false without calling Cloudflare for a token longer than 2048 characters', async () => {
    const { calls, fetchFn } = fakeFetch(json({ success: true }))
    expect(await verifyTurnstile('x'.repeat(2049), '203.0.113.9', 'sec', fetchFn)).toBe(false)
    expect(calls).toEqual([])
  })
})
