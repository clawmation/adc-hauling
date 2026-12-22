import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale, localePath } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]/residential'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const { residential: r } = await getDictionary(lang)
  return pageMetadata(lang, '/residential', { title: r.title, description: r.description })
}

export default async function Residential({ params }: PageProps<'/[lang]/residential'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const r = dict.residential
  const quote = localePath(lang, '/quote')
  const notTaken = site.doNotTake?.[lang]
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/residential" />
      <main id="main">
        <header className="wrap intro">
          <div>
            <h1>{r.heading}</h1>
            <p className="lead">{r.lead}</p>
            <Link className="btn btn-primary" href={quote}>{dict.header.getQuote}</Link>
          </div>
          <ul className="rows" aria-label={r.takeLabel}>
            {Object.values(r.take).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </header>

        <section className="wrap part" aria-labelledby="how">
          <h2 id="how">{r.howHeading}</h2>
          <ol className="rows">
            {Object.values(r.how).map((step) => <li key={step}>{step}</li>)}
          </ol>
        </section>

        <section className="wrap part" aria-labelledby="not-taken">
          <h2 id="not-taken">{r.notTakenHeading}</h2>
          <div className="part-body">
            <ul className="rows">
              {(notTaken ?? [r.notTakenPlaceholder]).map((item) => <li key={item}>{item}</li>)}
            </ul>
            <p>{r.notTakenNote}</p>
            <Link className="btn btn-primary" href={quote}>{dict.header.getQuote}</Link>
          </div>
        </section>
      </main>
      <Footer locale={lang} dict={dict} path="/residential" />
    </>
  )
}
