import Link from 'next/link'
import type { ReactNode } from 'react'
import { customerLogout } from '@/app/[lang]/account/actions'
import { Footer } from '@/components/Footer'
import { LangMenu } from '@/components/LangMenu'
import { site } from '@/config/site'
import type { Dictionary } from '@/i18n/get-dictionary'
import { localePath, type Locale } from '@/i18n/locales'
import type { AppUser } from '@/lib/server/accounts/sessions'

/** The frame around every signed-in business page: header, one main column, footer. */
export function AccountPage({
  locale,
  dict,
  user,
  path,
  children,
}: {
  locale: Locale
  dict: Dictionary
  user: AppUser
  path: '/account' | '/account/request' | '/account/sites' | '/account/details'
  children: ReactNode
}) {
  const t = dict.account
  const current = (to: string) => (path === to ? ('page' as const) : undefined)
  return (
    <>
      <a className="skip" href="#main">{dict.header.skip}</a>
      {user.isDemo && <p className="demo-bar">{t.demo}</p>}
      <header className="topbar">
        <div className="wrap adm-hdr">
          <Link className="logo" href={localePath(locale, '/account')}>
            <picture>
              <source srcSet="/images/logo.webp" type="image/webp" />
              <img src="/images/logo.png" width={720} height={254} alt={site.name} />
            </picture>
          </Link>
          <nav className="adm-nav" aria-label={t.nav}>
            <Link href={localePath(locale, '/account')} aria-current={current('/account')}>{t.pickups}</Link>
            <Link href={localePath(locale, '/account/sites')} aria-current={current('/account/sites')}>{t.sites}</Link>
            <Link href={localePath(locale, '/account/details')} aria-current={current('/account/details')}>{t.details}</Link>
          </nav>
          <LangMenu locale={locale} path={path} label={dict.header.language} />
          <form action={customerLogout.bind(null, locale)}>
            <button className="link-btn" type="submit">{t.logout}</button>
          </form>
        </div>
      </header>
      <main className="wrap adm" id="main">{children}</main>
      <Footer locale={locale} dict={dict} />
    </>
  )
}
