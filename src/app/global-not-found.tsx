import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { defaultLocale, hasLocale, localePath, type Locale } from '@/i18n/locales'
import { sans } from '@/app/fonts'
// gstack-lint-disable overflow-x-unclipped: globals.css sets overflow-x: clip on html and body, and the static pass does not follow this import
import '@/styles/globals.css'

// The server-rendered 404. Next.js cannot compose one from the [lang] root layout, so this page is the
// whole document; it has no params, so the proxy passes the locale in the x-locale request header.
async function requestLocale(): Promise<Locale> {
  const value = (await headers()).get('x-locale') ?? ''
  return hasLocale(value) ? value : defaultLocale
}

export async function generateMetadata(): Promise<Metadata> {
  const { notFound: t } = await getDictionary(await requestLocale())
  return { title: `${t.title}: ${site.name}`, description: t.body }
}

export default async function GlobalNotFound() {
  const locale = await requestLocale()
  const dict = await getDictionary(locale)
  const t = dict.notFound
  return (
    <html lang={locale} className={sans.variable}>
      <body>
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
      </body>
    </html>
  )
}
