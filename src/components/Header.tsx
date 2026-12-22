import Link from 'next/link'
import { localePath, type Locale } from '@/i18n/locales'
import type { Dictionary } from '@/i18n/get-dictionary'
import { site } from '@/config/site'
import { LangLink } from './LangLink'

export function Header({
  locale,
  dict,
  variant,
  path,
}: {
  locale: Locale
  dict: Dictionary
  variant: 'full' | 'form'
  /** The current page without a locale prefix; leave it out on a page that is not a route (the 404). */
  path?: string
}) {
  const h = dict.header
  const full = variant === 'full'
  // a link is current on its own page and on the pages under it (the quote button on /quote/sent)
  const current = (to: string) =>
    path === to || (to !== '/' && path?.startsWith(`${to}/`)) ? ('page' as const) : undefined
  return (
    <>
      <a className="skip" href="#main">{h.skip}</a>
      <div className="topbar">
        <div className="wrap">
          <header className={full ? 'hdr' : 'hdr hdr-form'}>
            <Link className="logo" href={localePath(locale, '/')} aria-current={current('/')}>
              <picture>
                <source srcSet="/images/logo.webp" type="image/webp" />
                <img src="/images/logo.png" width={720} height={254} alt={site.name} />
              </picture>
            </Link>
            {full && (
              <nav className="nav" aria-label={h.mainNav}>
                <Link href={localePath(locale, '/business')} aria-current={current('/business')}>{h.business}</Link>
                <Link href={localePath(locale, '/residential')} aria-current={current('/residential')}>{h.residential}</Link>
                <a href="#contact">{h.contact}</a>
              </nav>
            )}
            <LangLink locale={locale} path={path ?? '/'} label={h.langName} />
            <a className="tel" href={`tel:${site.phone.tel}`}>{site.phone.display}</a>
            {full && (
              <Link className="btn btn-primary" href={localePath(locale, '/quote')} aria-current={current('/quote')}>{h.getQuote}</Link>
            )}
          </header>
        </div>
      </div>
    </>
  )
}
