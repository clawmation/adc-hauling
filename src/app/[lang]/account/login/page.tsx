import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { customerLogin } from '@/app/[lang]/account/actions'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { LoginForm } from '@/components/account/LoginForm'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale, localePath } from '@/i18n/locales'
import { currentUser } from '@/lib/server/accounts/current-user'
import { isCustomer } from '@/lib/server/accounts/sessions'

export default async function CustomerLogin({ params }: PageProps<'/[lang]/account/login'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  if (isCustomer(await currentUser())) redirect(localePath(lang, '/account'))
  const dict = await getDictionary(lang)
  const t = dict.account.login
  return (
    <>
      <Header locale={lang} dict={dict} variant="form" path="/account/login" />
      <main className="login" id="main">
        <h1>{t.heading}</h1>
        <p className="lead">{t.lead}</p>
        <LoginForm action={customerLogin.bind(null, lang)} text={t} />
        <p className="aside">
          {t.noAccount} <Link href={`${localePath(lang, '/business')}#account`}>{t.open}</Link>
          <br />
          {t.forgot} <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a>
        </p>
      </main>
      <Footer locale={lang} dict={dict} />
    </>
  )
}
