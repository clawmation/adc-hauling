import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AccountPage } from '@/components/account/AccountPage'
import { PhoneOrEmail } from '@/components/PhoneOrEmail'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale, localePath } from '@/i18n/locales'
import { formatDay, formatPrice } from '@/lib/admin/jobs'
import { requireCustomer } from '@/lib/server/accounts/current-user'
import { getCompany, listPickups } from '@/lib/server/accounts/customer-repo'
import { createServiceClient } from '@/lib/server/supabase'

const LANGUAGE = { en: 'en-US', es: 'es-US', vi: 'vi-VN' }

export default async function Pickups({ params, searchParams }: PageProps<'/[lang]/account'>) {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  const user = await requireCustomer(lang)
  const db = createServiceClient()
  const [dict, company, pickups, { sent }] = await Promise.all([
    getDictionary(lang),
    getCompany(db, user.companyId),
    listPickups(db, user.companyId),
    searchParams,
  ])
  const t = dict.account.pickup
  // the day it was sent, on Houston's calendar
  const sentOn = (iso: string) => formatDay(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }), LANGUAGE[lang])
  return (
    <AccountPage locale={lang} dict={dict} user={user} path="/account">
      <div className="adm-top">
        <div>
          <h1>{dict.account.pickups}</h1>
          <p className="lead">{company.company}</p>
        </div>
        <Link className="btn btn-primary" href={localePath(lang, '/account/request')}>{t.request}</Link>
      </div>
      {sent !== undefined && <p className="notice" role="status">{t.sent}</p>}
      {pickups.length === 0 ? (
        <p className="empty">{t.empty}</p>
      ) : (
        <ul className="jobs">
          {pickups.map((p) => (
            <li key={p.id}>
              <div className="job">
                <span className="job-main">
                  <strong>{p.address ?? company.company}</strong>
                  <span>{p.description ?? t.noDescription}</span>
                </span>
                <span className="job-meta">{p.submittedAt && <span>{t.sentOn.replace('{date}', sentOn(p.submittedAt))}</span>}</span>
                <span className="job-state">
                  <span className="badge" data-status={p.jobStatus}>{t.status[p.jobStatus]}</span>
                  {p.priceCents !== null && <span>{formatPrice(p.priceCents)}</span>}
                  {p.scheduledDate && <span>{t.day.replace('{date}', formatDay(p.scheduledDate, LANGUAGE[lang]))}</span>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="aside">{t.call} <PhoneOrEmail dict={dict.contact} />.</p>
    </AccountPage>
  )
}
