'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { localePath, stripLocale } from '@/i18n/locales'
import { notFoundText } from '@/i18n/not-found-text'

export default function NotFound() {
  const { locale } = stripLocale(usePathname())
  const t = notFoundText[locale]
  return (
    <main className="wrap nf" id="main">
      <h1>{t.title}</h1>
      <p className="lead">{t.body}</p>
      <div className="ctas">
        <Link className="btn btn-quiet" href={localePath(locale, '/')}>{t.home}</Link>
        <Link className="btn btn-primary" href={localePath(locale, '/quote')}>{t.quote}</Link>
      </div>
    </main>
  )
}
