import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { PhoneOrEmail } from '@/components/PhoneOrEmail'
import { QuoteForm } from '@/components/quote/QuoteForm'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]/quote'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const { quote: q } = await getDictionary(lang)
  return pageMetadata(lang, '/quote', { title: q.title, description: q.metaDescription })
}

export default async function Quote({ params, searchParams }: PageProps<'/[lang]/quote'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const q = dict.quote
  // ?for=business opens the form with "A business" chosen; no page links with it yet
  const initialKind = (await searchParams).for === 'business' ? 'business' : 'home'
  return (
    <>
      <Header locale={lang} dict={dict} variant="form" path="/quote" />
      <div className="wrap">
        <main className="page" id="main">
          <div className="intro">
            <h1>{q.heading}</h1>
            <p className="lead">{q.lead}</p>
          </div>
          <QuoteForm locale={lang} dict={q} errors={dict.formErrors} initialKind={initialKind} phone={site.phone} />
          <p className="call">
            {q.call} <PhoneOrEmail dict={dict.contact} />.
          </p>
        </main>
      </div>
      <Footer locale={lang} dict={dict} path="/quote" />
    </>
  )
}
