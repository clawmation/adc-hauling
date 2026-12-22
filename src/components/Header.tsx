import Link from 'next/link'
import { localePath, type Locale } from '@/i18n/locales'
import type { Dictionary } from '@/i18n/get-dictionary'
import { site } from '@/config/site'
import { LangLink } from './LangLink'

export function Header({
  locale,
  dict,
  variant,
  path = '/',
}: {
  locale: Locale
  dict: Dictionary
  variant: 'full' | 'form'
  /** The current page without a locale prefix, for the language link. */
  path?: string
}) {
  const h = dict.header
  const full = variant === 'full'
  return (
    <>
      <a className="skip" href="#main">{h.skip}</a>
      <div className="topbar">
        <div className="wrap">
          <header className={full ? 'hdr' : 'hdr hdr-form'}>
            <Link className="logo" href={localePath(locale, '/')}>
              <picture>
                <source srcSet="/images/logo.webp" type="image/webp" />
                <img src="/images/logo.png" width={720} height={254} alt={site.name} />
              </picture>
            </Link>
            {full && (
              <nav className="nav" aria-label={h.mainNav}>
                <Link href={localePath(locale, '/business')}>{h.business}</Link>
                <Link href={localePath(locale, '/residential')}>{h.residential}</Link>
                <a href="#contact">{h.contact}</a>
              </nav>
            )}
            <LangLink locale={locale} path={path} label={h.langName} />
            <a className="tel" href={`tel:${site.phone.tel}`}>{site.phone.display}</a>
            {full && (
              <Link className="btn btn-primary" href={localePath(locale, '/quote')}>{h.getQuote}</Link>
            )}
          </header>
        </div>
      </div>
    </>
  )
}
