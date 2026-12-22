import type { Metadata } from 'next'
import Link from 'next/link'
import { AdminHeader } from '@/components/admin/AdminHeader'
import { formatMoment, formatPhone } from '@/lib/admin/jobs'
import { listCompanies, listRequests, type RequestSummary } from '@/lib/server/accounts/admin-repo'
import { requireOwner } from '@/lib/server/accounts/current-user'
import { createServiceClient } from '@/lib/server/supabase'

export const metadata: Metadata = { title: 'Businesses' }

function Applications({ rows }: { rows: RequestSummary[] }) {
  return (
    <ul className="jobs">
      {rows.map((r) => (
        <li key={r.id}>
          <Link href={`/admin/requests/${r.id}`}>
            <span className="job-main">
              <strong>{r.company ?? r.name ?? 'No name'}</strong>
              <span>{r.company ? r.name : null}</span>
            </span>
            <span className="job-meta">{r.submittedAt && <span>Sent {formatMoment(r.submittedAt)}</span>}</span>
            <span className="job-state">
              <span className="badge" data-status={r.jobStatus}>{r.jobStatus === 'declined' ? 'Declined' : 'Waiting'}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export default async function Businesses() {
  const user = await requireOwner()
  const db = createServiceClient()
  const [applications, companies] = await Promise.all([
    listRequests(db, user.isDemo, 'applications'),
    listCompanies(db, user.isDemo),
  ])
  const waiting = applications.filter((r) => !r.companyId && r.jobStatus !== 'declined')
  const declined = applications.filter((r) => !r.companyId && r.jobStatus === 'declined')
  return (
    <>
      <AdminHeader user={user} current="businesses" />
      <main className="wrap adm" id="main">
        <h1>Businesses</h1>
        <section aria-labelledby="waiting">
          <h2 id="waiting">Waiting for you</h2>
          {waiting.length === 0 ? <p className="empty">No one is waiting.</p> : <Applications rows={waiting} />}
        </section>
        <section aria-labelledby="approved">
          <h2 id="approved">Approved</h2>
          {companies.length === 0 ? (
            <p className="empty">No approved businesses yet.</p>
          ) : (
            <ul className="companies">
              {companies.map((c) => (
                <li className="card" key={c.id}>
                  <h3>{c.name}</h3>
                  <p>
                    {c.contactName}
                    {c.phone && <a href={`tel:${c.phone}`}>{formatPhone(c.phone)}</a>}
                    {c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}
                  </p>
                  {c.sites.length > 0 && <ul>{c.sites.map((s, i) => <li key={i}>{s}</li>)}</ul>}
                </li>
              ))}
            </ul>
          )}
        </section>
        {declined.length > 0 && (
          <section aria-labelledby="declined">
            <h2 id="declined">Declined</h2>
            <Applications rows={declined} />
          </section>
        )}
      </main>
    </>
  )
}
