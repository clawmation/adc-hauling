import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Header } from '@/components/Header'
import { Footer } from '@/components/Footer'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { pageMetadata } from '@/lib/seo'

export async function generateMetadata({ params }: PageProps<'/[lang]'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  return pageMetadata(lang, '/', { title: dict.home.title, description: dict.home.description })
}

// Placeholder until the full home page arrives.
export default async function Home({ params }: PageProps<'/[lang]'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  return (
    <>
      <Header locale={lang} dict={dict} variant="full" path="/" />
      <main id="main" className="wrap">
        <h1>{dict.home.title}</h1>
      </main>
      <Footer locale={lang} dict={dict} />
    </>
  )
}
