import type { Metadata } from 'next'
import Link from 'next/link'
import { AdminHeader } from '@/components/admin/AdminHeader'
import { JOB_STATUSES, JOB_STATUS_NAMES, formatDay, formatMoment, formatPrice, isJobStatus } from '@/lib/admin/jobs'
import { listRequests } from '@/lib/server/accounts/admin-repo'
import { requireOwner } from '@/lib/server/accounts/current-user'
import { createServiceClient } from '@/lib/server/supabase'

export const metadata: Metadata = { title: 'Requests' }

export default async function Requests({ searchParams }: PageProps<'/admin'>) {
  const user = await requireOwner()
  const { status } = await searchParams
  const shown = isJobStatus(status) ? status : null
  const all = await listRequests(createServiceClient(), user.isDemo, 'quotes')
  const rows = shown ? all.filter((r) => r.jobStatus === shown) : all
  return (
    <>
      <AdminHeader user={user} current="requests" />
      <main className="wrap adm" id="main">
        <h1>Requests</h1>
        <nav className="tabs" aria-label="Status">
          <Link href="/admin" aria-current={shown === null ? 'page' : undefined}>All <span>{all.length}</span></Link>
          {JOB_STATUSES.map((s) => (
            <Link key={s} href={`/admin?status=${s}`} aria-current={shown === s ? 'page' : undefined}>
              {JOB_STATUS_NAMES[s]} <span>{all.filter((r) => r.jobStatus === s).length}</span>
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <p className="empty">{shown ? 'Nothing here right now.' : 'No requests yet. They show up here as soon as someone sends one.'}</p>
        ) : (
          <ul className="jobs">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/requests/${r.id}`}>
                  <span className="job-main">
                    <strong>{r.company ?? r.name ?? 'No name'}</strong>
                    <span>{r.description ?? 'No description'}</span>
                  </span>
                  <span className="job-meta">
                    <span>{r.kind === 'home' ? 'Home' : 'Business'}{r.zip && `, ${r.zip}`}</span>
                    <span>{r.photoCount === 1 ? '1 photo' : `${r.photoCount} photos`}</span>
                    {r.submittedAt && <span>Sent {formatMoment(r.submittedAt)}</span>}
                  </span>
                  <span className="job-state">
                    <span className="badge" data-status={r.jobStatus}>{JOB_STATUS_NAMES[r.jobStatus]}</span>
                    {r.priceCents !== null && <span>{formatPrice(r.priceCents)}</span>}
                    {r.scheduledDate && <span>{formatDay(r.scheduledDate)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  )
}
