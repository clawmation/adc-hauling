import type { ReactNode } from 'react'
import { site } from '@/config/site'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { Locale } from '@/i18n/locales'

/** What ADC doesn't take, and what to ask about first. `children` goes below the lists. */
export function NotTaken({ locale, dict, children }: { locale: Locale; dict: Dictionary['notTaken']; children?: ReactNode }) {
  const lists = [
    { heading: dict.no, items: site.doNotTake[locale] },
    { heading: dict.ask, items: site.askFirst[locale] },
  ]
  return (
    <section className="wrap part" aria-labelledby="not-taken">
      <h2 id="not-taken">{dict.heading}</h2>
      <div className="part-body">
        <div className="limits">
          {lists.map(({ heading, items }) => (
            <div key={heading}>
              <h3>{heading}</h3>
              <ul className="rows">
                {items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <p>{dict.note}</p>
        {children}
      </div>
    </section>
  )
}
