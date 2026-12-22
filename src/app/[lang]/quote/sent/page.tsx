import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]/quote/sent'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const { sent: s } = await getDictionary(lang)
  return { ...pageMetadata(lang, '/quote/sent', { title: s.title, description: s.description }), robots: { index: false } }
}

export default async function QuoteSent({ params, searchParams }: PageProps<'/[lang]/quote/sent'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const s = dict.sent
  // the business form lands here with ?for=business: its photos are optional and it has no contact choice
  const business = (await searchParams).for === 'business'
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/quote/sent" />
      <main id="main">
        <header className="wrap intro">
          <div>
            <h1>{s.heading}</h1>
            <p className="lead">{s.lead}</p>
          </div>
          <ul className="rows">
            <li>{business ? s.businessLook : s.look}</li>
            <li>{business ? s.businessReply : s.reply}</li>
            <li>
              {s.call} <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a>.
            </li>
          </ul>
        </header>
      </main>
      <Footer locale={lang} dict={dict} path="/quote/sent" />
    </>
  )
}
