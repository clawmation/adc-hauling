export const locales = ['en', 'vi'] as const
export type Locale = (typeof locales)[number]
export const defaultLocale: Locale = 'en'

export function hasLocale(v: string): v is Locale {
  return (locales as readonly string[]).includes(v)
}

/** English lives at the root; every other locale is prefixed. */
export function localePath(locale: Locale, path: string): string {
  if (locale === defaultLocale) return path
  return path === '/' ? `/${locale}` : `/${locale}${path}`
}

export function stripLocale(pathname: string): { locale: Locale; path: string } {
  const [, first = '', ...rest] = pathname.split('/')
  if (first !== defaultLocale && hasLocale(first)) {
    return { locale: first, path: rest.length ? `/${rest.join('/')}` : '/' }
  }
  return { locale: defaultLocale, path: pathname }
}
