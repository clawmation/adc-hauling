import { notFound } from 'next/navigation'
import { AccountPage } from '@/components/account/AccountPage'
import { DetailsForm } from '@/components/account/DetailsForm'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { formatPhone } from '@/lib/admin/jobs'
import { requireCustomer } from '@/lib/server/accounts/current-user'
import { getCompany } from '@/lib/server/accounts/customer-repo'
import { createServiceClient } from '@/lib/server/supabase'

export default async function Details({ params }: PageProps<'/[lang]/account/details'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const user = await requireCustomer(lang)
  const [dict, c] = await Promise.all([getDictionary(lang), getCompany(createServiceClient(), user.companyId)])
  const t = dict.account.detail
  return (
    <AccountPage locale={lang} dict={dict} user={user} path="/account/details">
      <div className="adm-narrow">
        <h1>{c.company}</h1>
        <p className="lead">{t.lead}</p>
        <DetailsForm
          locale={lang}
          text={t}
          fields={dict.businessForm}
          errors={dict.formErrors}
          stored={{ name: c.name, phone: formatPhone(c.phone), email: c.email ?? '', frequency: c.frequency ?? '' }}
        />
      </div>
    </AccountPage>
  )
}
