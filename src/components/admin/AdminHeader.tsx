import Link from 'next/link'
import { ownerLogout } from '@/app/admin/actions'
import { site } from '@/config/site'
import type { AppUser } from '@/lib/server/accounts/sessions'

export function AdminHeader({ user, current }: { user: AppUser; current: 'requests' | 'businesses' }) {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {user.isDemo && <p className="demo-bar">Demo login: everything here is sample data.</p>}
      <header className="topbar">
        <div className="wrap adm-hdr">
          <Link className="logo" href="/admin">
            <picture>
              <source srcSet="/images/logo.webp" type="image/webp" />
              <img src="/images/logo.png" width={720} height={254} alt={site.name} />
            </picture>
          </Link>
          <nav className="adm-nav" aria-label="Main">
            <Link href="/admin" aria-current={current === 'requests' ? 'page' : undefined}>Requests</Link>
            <Link href="/admin/businesses" aria-current={current === 'businesses' ? 'page' : undefined}>Businesses</Link>
          </nav>
          <form action={ownerLogout}>
            <button className="link-btn" type="submit">Log out</button>
          </form>
        </div>
      </header>
    </>
  )
}
