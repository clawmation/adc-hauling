import type { Metadata } from 'next'
import { defaultLocale, localePath, locales, type Locale } from '@/i18n/locales'
import { site } from '@/config/site'

const ogLocale: Record<Locale, string> = { en: 'en_US', es: 'es_US', vi: 'vi_VN' }

export function pageMetadata(
  locale: Locale,
  path: string,
  text: { title: string; description: string },
): Metadata {
  const url = localePath(locale, path)
  return {
    title: text.title,
    description: text.description,
    alternates: {
      canonical: url,
      languages: {
        ...Object.fromEntries(locales.map((l) => [l, localePath(l, path)])),
        'x-default': localePath(defaultLocale, path),
      },
    },
    openGraph: {
      title: text.title,
      description: text.description,
      url,
      siteName: site.name,
      type: 'website',
      locale: ogLocale[locale],
      images: [{ url: '/og.jpg', width: 1200, height: 630 }],
    },
  }
}

export function localBusinessJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: site.name,
    telephone: site.phone.tel,
    email: site.email,
    areaServed: site.serviceArea.en,
    ...(site.googleBusinessProfileUrl ? { sameAs: [site.googleBusinessProfileUrl] } : {}),
  }
}
