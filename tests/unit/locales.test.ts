import { localePath, stripLocale, hasLocale } from '@/i18n/locales'

test('localePath', () => {
  expect(localePath('en', '/')).toBe('/')
  expect(localePath('en', '/quote')).toBe('/quote')
  expect(localePath('vi', '/')).toBe('/vi')
  expect(localePath('vi', '/quote/sent')).toBe('/vi/quote/sent')
})
test('stripLocale', () => {
  expect(stripLocale('/vi/quote')).toEqual({ locale: 'vi', path: '/quote' })
  expect(stripLocale('/es/quote')).toEqual({ locale: 'es', path: '/quote' })
  expect(stripLocale('/essay')).toEqual({ locale: 'en', path: '/essay' })
  expect(stripLocale('/vi')).toEqual({ locale: 'vi', path: '/' })
  expect(stripLocale('/quote')).toEqual({ locale: 'en', path: '/quote' })
  expect(stripLocale('/video')).toEqual({ locale: 'en', path: '/video' })
})
test('hasLocale', () => {
  expect(hasLocale('vi')).toBe(true)
  expect(hasLocale('es')).toBe(true)
  expect(hasLocale('fr')).toBe(false)
})
