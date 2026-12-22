import { notFound } from 'next/navigation'
import { dropSite } from '@/app/[lang]/account/actions'
import { AccountPage } from '@/components/account/AccountPage'
import { SiteForm } from '@/components/account/SiteForm'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import { requireCustomer } from '@/lib/server/accounts/current-user'
import { listSites } from '@/lib/server/accounts/customer-repo'
import { createServiceClient } from '@/lib/server/supabase'

export default async function Sites({ params }: PageProps<'/[lang]/account/sites'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const user = await requireCustomer(lang)
  const [dict, sites] = await Promise.all([getDictionary(lang), listSites(createServiceClient(), user.companyId)])
  const t = dict.account.site
  return (
    <AccountPage locale={lang} dict={dict} user={user} path="/account/sites">
      <div className="adm-narrow">
        <h1>{dict.account.sites}</h1>
        <p className="lead">{t.lead}</p>
        {sites.length === 0 ? (
          <p className="empty">{t.empty}</p>
        ) : (
          <ul className="sites">
            {sites.map((s) => (
              <li key={s.id}>
                <span>{s.address}</span>
                <form action={dropSite.bind(null, lang, s.id)}>
                  <button className="link-btn" type="submit" aria-label={`${t.remove}: ${s.address}`}>{t.remove}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <SiteForm locale={lang} text={t} errors={dict.formErrors} />
      </div>
    </AccountPage>
  )
}
