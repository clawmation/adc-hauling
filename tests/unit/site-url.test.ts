import { afterEach, expect, test, vi } from 'vitest'
import { siteUrl } from '@/lib/site-url'

afterEach(() => vi.unstubAllEnvs())

const stub = (own: string, vercel: string) => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', own)
  vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', vercel)
}

test("Vercel's production domain is used when no address is set", () => {
  stub('', 'adc-hauling.vercel.app')
  expect(siteUrl()).toBe('https://adc-hauling.vercel.app')
})

test('an address set by hand wins, without its trailing slash', () => {
  stub('https://adchauling.com/', 'adc-hauling.vercel.app')
  expect(siteUrl()).toBe('https://adchauling.com')
})

test('with neither, it is the local address', () => {
  stub('', '')
  expect(siteUrl()).toBe('http://localhost:3100')
})
