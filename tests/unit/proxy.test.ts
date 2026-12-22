import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'

const run = (p: string) => proxy(new NextRequest(`http://localhost${p}`))

test('english root is rewritten to /en', () => {
  expect(run('/quote').headers.get('x-middleware-rewrite')).toBe('http://localhost/en/quote')
  expect(run('/').headers.get('x-middleware-rewrite')).toBe('http://localhost/en')
})
test('/en prefix redirects to the unprefixed url', () => {
  const r = run('/en/quote?for=business')
  expect(r.status).toBe(308)
  expect(r.headers.get('location')).toBe('http://localhost/quote?for=business')
})
test('/vi passes through', () => {
  expect(run('/vi/quote').headers.get('x-middleware-rewrite')).toBeNull()
})
test('browser language never redirects', () => {
  const r = proxy(new NextRequest('http://localhost/quote', { headers: { 'accept-language': 'vi-VN,vi;q=0.9' } }))
  expect(r.headers.get('x-middleware-rewrite')).toBe('http://localhost/en/quote')
  expect(r.headers.get('location')).toBeNull()
})
