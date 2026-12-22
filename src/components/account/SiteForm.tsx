'use client'
import { useActionState } from 'react'
import { saveSite, type FieldState } from '@/app/[lang]/account/actions'
import { FieldError } from '@/components/quote/FieldError'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { Locale } from '@/i18n/locales'

export function SiteForm({ locale, text: t, errors: messages }: { locale: Locale; text: Dictionary['account']['site']; errors: Dictionary['formErrors'] }) {
  const [state, action, pending] = useActionState<FieldState & { typed: string }, FormData>(
    async (_, form) => {
      const next = await saveSite(locale, form)
      return { ...next, typed: next.saved ? '' : String(form.get('address') ?? '') }
    },
    { saved: false, errors: {}, typed: '' },
  )
  const error = state.errors.address
  return (
    <form className="card step" action={action} noValidate>
      <div className="field">
        <label htmlFor="address">{t.address}</label>
        <input
          id="address"
          name="address"
          autoComplete="off"
          defaultValue={state.typed}
          {...(error ? { 'aria-invalid': true, 'aria-describedby': 'address-error' } : {})}
        />
        <FieldError id="address-error" message={error && messages[error]} />
      </div>
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? t.adding : t.add}</button>
    </form>
  )
}
