import 'server-only'

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
/** Cloudflare's documented maximum token length. */
const MAX_TOKEN_LENGTH = 2048

/**
 * Asks Cloudflare whether the browser's Turnstile token is valid. False on any doubt:
 * a refusal, a non-200 answer, an unexpected body, a network error or a 10 s timeout.
 */
export async function verifyTurnstile(
  token: string,
  ip: string,
  secret: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (token.length > MAX_TOKEN_LENGTH) return false
  const form = new URLSearchParams({ secret, response: token })
  if (ip !== 'unknown') form.set('remoteip', ip)
  try {
    const res = await fetchFn(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(10_000) })
    if (res.status !== 200) return false
    const data: unknown = await res.json()
    return typeof data === 'object' && data !== null && 'success' in data && data.success === true
  } catch {
    return false
  }
}
