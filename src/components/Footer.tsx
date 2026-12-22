import Link from 'next/link'
import { localePath, type Locale } from '@/i18n/locales'
import type { Dictionary } from '@/i18n/get-dictionary'
import { site } from '@/config/site'

export function Footer({ locale, dict, path }: { locale: Locale; dict: Dictionary; path?: string }) {
  const f = dict.footer
  return (
    <footer className="ftr" id="contact">
      <div className="wrap">
        <span className="name">{site.name}</span>
        <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a>
        <a href={`mailto:${site.email}`}>{site.email}</a>
        <span>{site.serviceArea[locale]}</span>
        <Link href={localePath(locale, '/privacy')} aria-current={path === '/privacy' ? 'page' : undefined}>{f.privacy}</Link>
        {site.googleBusinessProfileUrl && <a href={site.googleBusinessProfileUrl}>{f.googleProfile}</a>}
        <span>© {new Date().getFullYear()} {f.rights}</span>
      </div>
    </footer>
  )
}
