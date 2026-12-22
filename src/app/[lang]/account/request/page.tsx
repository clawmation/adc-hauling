import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AccountPage } from '@/components/account/AccountPage'
import { PickupForm } from '@/components/account/PickupForm'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale, localePath } from '@/i18n/locales'
import { requireCustomer } from '@/lib/server/accounts/current-user'
import { listSites } from '@/lib/server/accounts/customer-repo'
import { createServiceClient } from '@/lib/server/supabase'

export default async function RequestPickup({ params }: PageProps<'/[lang]/account/request'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const user = await requireCustomer(lang)
  const [dict, sites] = await Promise.all([getDictionary(lang), listSites(createServiceClient(), user.companyId)])
  const t = dict.account.pickup
  return (
    <AccountPage locale={lang} dict={dict} user={user} path="/account/request">
      <div className="adm-narrow">
        <Link className="back" href={localePath(lang, '/account')}>{dict.account.pickups}</Link>
        <h1>{t.request}</h1>
        {sites.length === 0 ? (
          <>
            <p className="lead">{t.noSites}</p>
            <Link className="btn btn-primary" href={localePath(lang, '/account/sites')}>{t.addSite}</Link>
          </>
        ) : (
          <>
            <p className="lead">{t.lead}</p>
            <PickupForm locale={lang} sites={sites} text={t} quote={dict.quote} errors={dict.formErrors} phone={site.phone} />
          </>
        )}
      </div>
    </AccountPage>
  )
}
