'use client'
import { useActionState } from 'react'
import { pickPassword, type PasswordError } from '@/app/[lang]/account/actions'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { Locale } from '@/i18n/locales'

/** Picks a password with a one-time link. The link's token sits after # in the address, so only this page reads it. */
export function PasswordForm({ locale, text: t }: { locale: Locale; text: Dictionary['account']['password'] & { down: string; limited: string } }) {
  const [error, action, pending] = useActionState<PasswordError | 'mismatch' | null, FormData>(async (_, form) => {
    const password = String(form.get('password') ?? '')
    if (password !== form.get('again')) return 'mismatch'
    return pickPassword(locale, window.location.hash.slice(1), password)
  }, null)
  return (
    <form className="card step" action={action}>
      <div role="alert">{error && <p className="form-alert">{t[error]}</p>}</div>
      <div className="field">
        <label htmlFor="password">{t.password}</label>
        <input id="password" name="password" type="password" autoComplete="new-password" required />
      </div>
      <div className="field">
        <label htmlFor="again">{t.again}</label>
        <input id="again" name="again" type="password" autoComplete="new-password" required />
      </div>
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? t.busy : t.submit}</button>
    </form>
  )
}
