import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { hasLocale, locales } from '@/i18n/locales'
import { localBusinessJsonLd } from '@/lib/seo'
import { siteUrl } from '@/lib/site-url'
import { SiteAnalytics } from '@/components/SiteAnalytics'
import { sans } from '@/app/fonts'
// gstack-lint-disable overflow-x-unclipped: globals.css sets overflow-x: clip on html and body, and the static pass does not follow this import
import '@/styles/globals.css'

export const dynamicParams = false

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }))
}

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
}

export default async function RootLayout({ children, params }: LayoutProps<'/[lang]'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  return (
    <html lang={lang} className={sans.variable}>
      <body>
        {children}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(localBusinessJsonLd()) }} />
        <SiteAnalytics />
      </body>
    </html>
  )
}
