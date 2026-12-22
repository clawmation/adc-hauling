import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]/privacy'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const { privacy: p } = await getDictionary(lang)
  return pageMetadata(lang, '/privacy', { title: p.title, description: p.description })
}

export default async function Privacy({ params }: PageProps<'/[lang]/privacy'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const p = dict.privacy
  // Resend handles nothing until email is on. Read at build time, like the deploy's other settings.
  const emailOn = process.env.EMAIL_TRANSPORT === 'resend'
  const who = Object.entries(p.who).filter(([key]) => key !== 'resend' || emailOn)
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/privacy" />
      <main id="main">
        <header className="wrap intro">
          <div>
            <h1>{p.heading}</h1>
            <p className="lead">{p.lead}</p>
          </div>
          <ul className="rows" aria-label={p.collectLabel}>
            {Object.values(p.collect).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </header>

        <section className="wrap part" aria-labelledby="keep">
          <h2 id="keep">{p.keepHeading}</h2>
          <ul className="rows">
            {Object.values(p.keep).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </section>

        <section className="wrap part" aria-labelledby="who">
          <h2 id="who">{p.whoHeading}</h2>
          <ul className="rows">
            {who.map(([key, item]) => <li key={key}>{item}</li>)}
          </ul>
        </section>

        <section className="wrap part" aria-labelledby="delete">
          <h2 id="delete">{p.deleteHeading}</h2>
          <ul className="rows">
            <li>{p.deleteCall} <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a></li>
            <li>{p.deleteEmail} <a href={`mailto:${site.email}`}>{site.email}</a></li>
            <li>{p.deleteWho}</li>
          </ul>
        </section>
      </main>
      <Footer locale={lang} dict={dict} path="/privacy" />
    </>
  )
}
