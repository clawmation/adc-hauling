import { clientIp, hashIp, hashToken, newSubmitToken, tokenMatches } from '@/lib/server/crypto'

test('token hash round trip', () => {
  const { token, hash } = newSubmitToken()
  expect(hashToken(token)).toBe(hash)
  expect(token.length).toBeGreaterThanOrEqual(43)
  expect(hash).toMatch(/^[0-9a-f]{64}$/)
  expect(newSubmitToken().token).not.toBe(token)
})

test('clientIp takes the first forwarded address', () => {
  expect(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))).toBe('203.0.113.9')
  expect(clientIp(new Headers())).toBe('unknown')
})

test('hashIp is keyed by the salt and hides the address', () => {
  const h = hashIp('203.0.113.9', 'salt-a')
  expect(h).toMatch(/^[0-9a-f]{64}$/)
  expect(hashIp('203.0.113.9', 'salt-a')).toBe(h)
  expect(hashIp('203.0.113.9', 'salt-b')).not.toBe(h)
  expect(hashIp('203.0.113.10', 'salt-a')).not.toBe(h)
})

test('tokenMatches compares the token hash with the stored one', () => {
  const { token, hash } = newSubmitToken()
  expect(tokenMatches(token, hash)).toBe(true)
  expect(tokenMatches(`${token}x`, hash)).toBe(false)
  expect(tokenMatches(token, hashToken('other'))).toBe(false)
  // A stored value of another length is a mismatch, not an error.
  expect(tokenMatches(token, 'test-1-abcdef01:token')).toBe(false)
  expect(tokenMatches(token, '')).toBe(false)
})
