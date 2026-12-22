import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { PasswordForm } from '@/components/account/PasswordForm'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'

export const metadata: Metadata = { referrer: 'no-referrer' }

export default async function PickPassword({ params }: PageProps<'/[lang]/account/password'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const dict = await getDictionary(lang)
  const t = dict.account.password
  return (
    <>
      <Header locale={lang} dict={dict} variant="form" path="/account/password" />
      <main className="login" id="main">
        <h1>{t.heading}</h1>
        <p className="lead">{t.lead}</p>
        <PasswordForm locale={lang} text={{ ...t, down: dict.account.login.down, limited: dict.account.login.limited }} />
      </main>
      <Footer locale={lang} dict={dict} />
    </>
  )
}
