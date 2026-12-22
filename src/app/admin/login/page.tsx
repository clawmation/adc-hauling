import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LoginForm } from '@/components/admin/LoginForm'
import { site } from '@/config/site'
import { currentUser } from '@/lib/server/accounts/current-user'

export const metadata: Metadata = { title: 'Log in' }

export default async function OwnerLogin() {
  if ((await currentUser())?.role === 'owner') redirect('/admin')
  return (
    <main className="login">
      <picture>
        <source srcSet="/images/logo.webp" type="image/webp" />
        <img src="/images/logo.png" width={720} height={254} alt={site.name} />
      </picture>
      <h1>Log in</h1>
      <LoginForm />
    </main>
  )
}
