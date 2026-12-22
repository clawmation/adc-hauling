'use client'
import { useEffect, useRef } from 'react'
import { localeNames, localePath, locales, type Locale } from '@/i18n/locales'

/**
 * The language menu: the current language, opening to a link to this page in each language.
 * `path` has no locale prefix. It is a details element, so it opens without JavaScript too;
 * the effect only adds closing on Escape, on a click outside, and when focus leaves.
 */
export function LangMenu({ locale, path, label }: { locale: Locale; path: string; label: string }) {
  const ref = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const menu = ref.current
    if (!menu) return
    const onOutside = (e: Event) => {
      if (menu.open && !menu.contains(e.target as Node)) menu.open = false
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !menu.open) return
      menu.open = false
      menu.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('focusin', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('focusin', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <details className="lang" ref={ref}>
      <summary aria-label={`${label}: ${localeNames[locale]}`}>
        {localeNames[locale]}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </summary>
      <ul>
        {locales.map((l) => (
          <li key={l}>
            <a href={localePath(l, path)} hrefLang={l} lang={l} aria-current={l === locale ? 'true' : undefined}>
              {localeNames[l]}
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}
