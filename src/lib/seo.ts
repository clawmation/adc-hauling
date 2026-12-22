import type { Metadata } from 'next'
import { localePath, type Locale } from '@/i18n/locales'
import { site } from '@/config/site'

const ogLocale: Record<Locale, string> = { en: 'en_US', vi: 'vi_VN' }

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
      languages: { en: localePath('en', path), vi: localePath('vi', path), 'x-default': localePath('en', path) },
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
