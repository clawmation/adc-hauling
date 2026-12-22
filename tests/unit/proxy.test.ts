// Next's matcher helper reads AsyncLocalStorage from globalThis when it loads, as the Next server provides it.
await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
})

import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest } from 'next/server'
import { config, proxy } from '@/proxy'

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
test('/vi and /es pass through', () => {
  for (const p of ['/vi', '/vi/quote', '/es', '/es/quote']) expect(run(p).headers.get('x-middleware-rewrite'), p).toBeNull()
  expect(run('/essay').headers.get('x-middleware-rewrite')).toBe('http://localhost/en/essay')
})
test('the owner pages keep their own path', () => {
  for (const p of ['/admin', '/admin/login', '/admin/requests/x']) {
    expect(run(p).headers.get('x-middleware-rewrite'), p).toBeNull()
    expect(run(p).headers.get('location'), p).toBeNull()
  }
  expect(run('/administrator').headers.get('x-middleware-rewrite')).toBe('http://localhost/en/administrator')
})
test('browser language never redirects', () => {
  const r = proxy(new NextRequest('http://localhost/quote', { headers: { 'accept-language': 'vi-VN,vi;q=0.9' } }))
  expect(r.headers.get('x-middleware-rewrite')).toBe('http://localhost/en/quote')
  expect(r.headers.get('location')).toBeNull()
})
test('the locale reaches the global 404 in a request header', () => {
  expect(run('/vi/nope').headers.get('x-middleware-request-x-locale')).toBe('vi')
  expect(run('/es/nope').headers.get('x-middleware-request-x-locale')).toBe('es')
  expect(run('/nope').headers.get('x-middleware-request-x-locale')).toBe('en')
})
test('the proxy never runs for Vercel Analytics, so its script and beacons are not rewritten or redirected', () => {
  // the matcher as Next compiles it (next/experimental/testing/server)
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url })
  for (const url of ['/_vercel/insights/script.js', '/_vercel/insights/view', '/_vercel/speed-insights/script.js'])
    expect(runs(url), url).toBe(false)
  for (const url of ['/', '/quote', '/vi/quote', '/en/quote']) expect(runs(url), url).toBe(true)
})
