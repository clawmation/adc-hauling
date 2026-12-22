import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { Header } from './Header'
import { Footer } from './Footer'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { defaultLocale, hasLocale, localePath, type Locale } from '@/i18n/locales'

// The one 404, rendered by app/global-not-found.tsx (unmatched urls) and app/[lang]/not-found.tsx
// (notFound() in a page). Neither gets params, so the proxy passes the locale in the x-locale header.

export async function notFoundLocale(): Promise<Locale> {
  const value = (await headers()).get('x-locale') ?? ''
  return hasLocale(value) ? value : defaultLocale
}

export async function notFoundMetadata(): Promise<Metadata> {
  const { notFound: t } = await getDictionary(await notFoundLocale())
  return { title: `${t.title}: ${site.name}`, description: t.body }
}

export async function NotFound({ locale }: { locale: Locale }) {
  const dict = await getDictionary(locale)
  const t = dict.notFound
  return (
    <>
      <Header locale={locale} dict={dict} variant="form" />
      <main id="main">
        <header className="wrap intro">
          <div>
            <h1>{t.title}</h1>
            <p className="lead">{t.body}</p>
            <div className="ctas">
              <Link className="btn btn-quiet" href={localePath(locale, '/')}>{t.home}</Link>
              <Link className="btn btn-primary" href={localePath(locale, '/quote')}>{t.quote}</Link>
            </div>
          </div>
        </header>
      </main>
      <Footer locale={locale} dict={dict} />
    </>
  )
}
