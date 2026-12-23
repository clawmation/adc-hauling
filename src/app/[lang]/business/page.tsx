import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { NotTaken } from '@/components/NotTaken'
import { PhoneOrEmail } from '@/components/PhoneOrEmail'
import { BusinessForm } from '@/components/business/BusinessForm'
import { site } from '@/config/site'
import { hasLocale, localePath } from '@/i18n/locales'
import { getDictionary } from '@/i18n/get-dictionary'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]/business'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const { business: b } = await getDictionary(lang)
  return pageMetadata(lang, '/business', { title: b.title, description: b.description })
}

export default async function Business({ params }: PageProps<'/[lang]/business'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const b = dict.business
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/business" />
      <main id="main">
        <header className="wrap intro">
          <div>
            <h1>{b.heading}</h1>
            <p className="lead">{b.lead}</p>
            <a className="btn btn-primary" href="#account">{b.cta}</a>
          </div>
          <ul className="rows" aria-label={b.haulLabel}>
            {Object.values(b.haul).map((item) => <li key={item}>{item}</li>)}
          </ul>
        </header>

        <NotTaken locale={lang} dict={dict.notTaken} />

        <section className="wrap part" id="account" aria-labelledby="account-heading">
          <h2 id="account-heading">{b.accountHeading}</h2>
          <div className="part-body">
            <p>{b.accountIntro}</p>
            <p>{b.accountSchedule}</p>
            <p>{b.haveAccount} <Link href={localePath(lang, '/account/login')}>{b.logIn}</Link></p>
            <BusinessForm locale={lang} dict={dict.businessForm} photos={dict.quote.photos} errors={dict.formErrors} phone={site.phone} />
            <p>
              {b.accountCall} <PhoneOrEmail dict={dict.contact} />.
            </p>
          </div>
        </section>
      </main>
      <Footer locale={lang} dict={dict} path="/business" />
    </>
  )
}
