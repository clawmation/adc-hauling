import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale, localePath } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  return pageMetadata(lang, '/', { title: dict.home.title, description: dict.home.description })
}

export default async function Home({ params }: PageProps<'/[lang]'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const h = dict.home
  const quote = localePath(lang, '/quote')
  const business = localePath(lang, '/business')
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/" />
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <symbol id="arrow" viewBox="0 0 16 16">
          <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </symbol>
      </svg>

      <div className="hero-band">
        <Image className="hero-photo" src="/images/hero-truck.jpg" alt={h.heroAlt} fill preload sizes="100vw" />
        <div className="hero-tint" />
        <div className="wrap">
          <main className="hero" id="main">
            <div>
              <h1>{h.headline}</h1>
              <p className="lead">{h.lead}</p>
              <div className="ctas">
                <Link className="btn btn-primary" href={quote}>
                  {dict.header.getQuote} <svg width="16" height="16" aria-hidden="true"><use href="#arrow" /></svg>
                </Link>
                <Link className="btn btn-outline" href={business}>{h.businessAccounts}</Link>
              </div>
            </div>
          </main>
        </div>
      </div>

      <section className="who" aria-label={h.who}>
        <div className="wrap who-grid">
          <article className="door" id="business">
            <Image src="/images/renovation.jpg" width={1200} height={800} sizes="(max-width: 980px) 100vw, (max-width: 1440px) 686px, 806px" alt={h.business.photoAlt} />
            <div className="door-body">
              <h2>{h.business.heading}</h2>
              <p className="for">{h.business.for}</p>
              <ul>
                {Object.values(h.business.items).map((item) => <li key={item}>{item}</li>)}
              </ul>
              <Link className="go" href={business}>
                {h.business.link} <svg width="14" height="14" aria-hidden="true"><use href="#arrow" /></svg>
              </Link>
            </div>
          </article>
          <article className="door" id="homes">
            <Image src="/images/furniture.jpg" width={1200} height={800} sizes="(max-width: 980px) 100vw, (max-width: 1440px) 686px, 806px" alt={h.homes.photoAlt} />
            <div className="door-body">
              <h2>{h.homes.heading}</h2>
              <p className="for">{h.homes.for}</p>
              <ul>
                {Object.values(h.homes.items).map((item) => <li key={item}>{item}</li>)}
              </ul>
              <Link className="go" href={quote}>
                {dict.header.getQuote} <svg width="14" height="14" aria-hidden="true"><use href="#arrow" /></svg>
              </Link>
            </div>
          </article>
        </div>
      </section>

      <Footer locale={lang} dict={dict} path="/" />
    </>
  )
}
