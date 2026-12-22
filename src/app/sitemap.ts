import type { MetadataRoute } from 'next'
import { localePath, locales } from '@/i18n/locales'

const paths = ['/', '/quote', '/quote/sent', '/business', '/residential', '/privacy']

export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3100').replace(/\/$/, '')
  return locales.flatMap((locale) =>
    paths.map((path) => ({
      url: base + localePath(locale, path),
      alternates: {
        languages: Object.fromEntries(locales.map((l) => [l, base + localePath(l, path)])),
      },
    })),
  )
}
