import { localePath, locales, type Locale } from '@/i18n/locales'

/** Links to the same page in the other language. `path` has no locale prefix. */
export function LangLink({ locale, path, label }: { locale: Locale; path: string; label: string }) {
  const other = locales.find((l) => l !== locale) as Locale
  return (
    <a className="lang" href={localePath(other, path)} hrefLang={other} lang={other}>
      {label}
    </a>
  )
}
