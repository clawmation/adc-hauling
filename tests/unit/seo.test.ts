import { localBusinessJsonLd, pageMetadata } from '@/lib/seo'
import { site } from '@/config/site'

test('pageMetadata alternates', () => {
  const m = pageMetadata('vi', '/quote', { title: 'T', description: 'D' })
  expect(m.alternates?.canonical).toBe('/vi/quote')
  expect(m.alternates?.languages).toEqual({ en: '/quote', vi: '/vi/quote', 'x-default': '/quote' })
  expect(m.openGraph?.locale).toBe('vi_VN')
})
test('localBusinessJsonLd uses config values only', () => {
  const j = localBusinessJsonLd()
  expect(j['@type']).toBe('LocalBusiness')
  expect(j.telephone).toBe(site.phone.tel)
  expect(JSON.stringify(j)).not.toMatch(/licens|insur|years/i)
})
