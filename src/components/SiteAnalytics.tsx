'use client'
import { Analytics } from '@vercel/analytics/next'

/** Counts visits to the public pages only: an account page's address can hold a one-time login token. */
export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => (/\/account(\/|$|[?#])/.test(event.url) ? null : event)} />
}
