import type { MetadataRoute } from 'next'
import { localePath, locales } from '@/i18n/locales'
import { siteUrl } from '@/lib/site-url'

// /quote/sent is left out: it is noindex
const paths = ['/', '/quote', '/business', '/residential', '/privacy']

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl()
  return locales.flatMap((locale) =>
    paths.map((path) => ({
      url: base + localePath(locale, path),
      alternates: {
        languages: Object.fromEntries(locales.map((l) => [l, base + localePath(l, path)])),
      },
    })),
  )
}
