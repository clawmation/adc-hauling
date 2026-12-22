import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { approve, setDeclined } from '@/app/admin/actions'
import { AdminHeader } from '@/components/admin/AdminHeader'
import { JobForm } from '@/components/admin/JobForm'
import { formatDay, formatMoment, formatPhone } from '@/lib/admin/jobs'
import { getRequest } from '@/lib/server/accounts/admin-repo'
import { requireOwner } from '@/lib/server/accounts/current-user'
import { createServiceClient } from '@/lib/server/supabase'

export const metadata: Metadata = { title: 'Request' }

const LANGUAGE = { en: 'English', es: 'Spanish', vi: 'Vietnamese' }
const CONTACT = { text: 'Text', call: 'Call', email: 'Email' }
const FREQUENCY = {
  one_time: 'One time',
  weekly: 'Weekly',
  every_two_weeks: 'Every two weeks',
  monthly: 'Monthly',
  as_needed: 'As needed',
}

export default async function RequestPage({ params }: PageProps<'/admin/requests/[id]'>) {
  const user = await requireOwner()
  const { id } = await params
  const r = await getRequest(createServiceClient(), user.isDemo, id)
  if (!r) notFound()
  const application = r.kind === 'business_account'
  const facts: [string, ReactNode][] = [
    ['Contact', r.company ? r.name : null],
    ['Phone', r.phone && <a href={`tel:${r.phone}`}>{formatPhone(r.phone)}</a>],
    ['Email', r.email && <a href={`mailto:${r.email}`}>{r.email}</a>],
    ['Best way to reach', r.contactPref && CONTACT[r.contactPref]],
    ['Language', LANGUAGE[r.locale]],
    ['ZIP code', r.zip],
    ['Address', r.address],
    ['Preferred date', r.preferredDate && formatDay(r.preferredDate)],
    ['Number of sites', r.siteCount],
    ['Sites', r.sites],
    ['How often', r.frequency && FREQUENCY[r.frequency]],
    [application ? 'Material' : 'Description', r.description],
    ['Notes', r.notes],
  ]
  return (
    <>
      <AdminHeader user={user} current={application ? 'businesses' : 'requests'} />
      <main className="wrap adm" id="main">
        <Link className="back" href={application ? '/admin/businesses' : '/admin'}>{application ? 'All businesses' : 'All requests'}</Link>
        <h1>{r.company ?? r.name ?? 'No name'}</h1>
        <p className="lead">
          {application ? 'Business account' : r.kind === 'home' ? 'Home' : 'Business'}
          {r.submittedAt && `, sent ${formatMoment(r.submittedAt)}`}
        </p>
        <div className="adm-cols">
          <div>
            <dl className="facts">
              {facts.map(([label, value]) =>
                value ? (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            {r.photos.length > 0 && (
              <ul className="shots">
                {r.photos.map((p, i) => (
                  <li key={p.n}>
                    <a href={p.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a private link that expires; the image optimizer would cache a copy */}
                      {p.thumbUrl ? <img src={p.thumbUrl} alt={`Photo ${i + 1}`} /> : <span>Open photo {i + 1}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!application ? (
            <JobForm id={r.id} job={{ status: r.jobStatus, priceCents: r.priceCents, date: r.scheduledDate }} />
          ) : (
            <section className="card step" aria-labelledby="decide">
              <h2 id="decide">{r.companyId ? 'Approved' : r.jobStatus === 'declined' ? 'Declined' : 'Approve this business?'}</h2>
              {r.companyId ? (
                <p>This company is on your list of businesses.</p>
              ) : (
                <>
                  <p>Approving adds it to your list of businesses with the sites it gave.</p>
                  <div className="ctas">
                    <form action={approve.bind(null, r.id)}>
                      <button className="btn btn-primary" type="submit">Approve</button>
                    </form>
                    <form action={setDeclined.bind(null, r.id, r.jobStatus !== 'declined')}>
                      <button className="btn btn-quiet" type="submit">{r.jobStatus === 'declined' ? 'Put back' : 'Decline'}</button>
                    </form>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
      </main>
    </>
  )
}
