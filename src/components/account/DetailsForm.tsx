'use client'
import { useActionState } from 'react'
import { saveDetails, type FieldState } from '@/app/[lang]/account/actions'
import { FieldError } from '@/components/quote/FieldError'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { Locale } from '@/i18n/locales'

type Key = 'name' | 'phone' | 'email' | 'frequency'

/** Who to contact and how often. What was typed stays after an error. */
export function DetailsForm({
  locale,
  text: t,
  fields: f,
  errors: messages,
  stored,
}: {
  locale: Locale
  text: Dictionary['account']['detail']
  fields: Dictionary['businessForm']
  errors: Dictionary['formErrors']
  stored: Record<Key, string>
}) {
  const [state, action, pending] = useActionState<FieldState & { typed: FormData | null }, FormData>(
    async (_, form) => {
      const next = await saveDetails(locale, form)
      return { ...next, typed: next.saved ? null : form }
    },
    { saved: false, errors: {}, typed: null },
  )
  const props = (key: Key) => ({
    id: key,
    name: key,
    defaultValue: state.typed ? String(state.typed.get(key) ?? '') : stored[key],
    ...(state.errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${key}-error` } : {}),
  })
  const error = (key: Key) => <FieldError id={`${key}-error`} message={state.errors[key] && messages[state.errors[key]]} />
  return (
    <form className="card step" action={action} noValidate>
      <div className="field">
        <label htmlFor="name">{f.name}</label>
        <input autoComplete="name" {...props('name')} />
        {error('name')}
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="phone">{f.phone}</label>
          <input type="tel" autoComplete="tel" {...props('phone')} />
          {error('phone')}
        </div>
        <div className="field">
          <label htmlFor="email">{f.email}</label>
          <input type="email" autoComplete="email" {...props('email')} />
          {error('email')}
        </div>
      </div>
      <div className="field">
        <label htmlFor="frequency">{f.frequency}</label>
        {/* keyed by its value: React only reads a select's default once */}
        <select key={props('frequency').defaultValue} {...props('frequency')}>
          <option value="" disabled>{f.choose}</option>
          {Object.entries(f.frequencies).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {error('frequency')}
      </div>
      <div className="actions">
        <p className="fine" role="status">{pending ? t.saving : state.saved ? t.saved : ''}</p>
        <button className="btn btn-primary" type="submit" disabled={pending}>{t.save}</button>
      </div>
    </form>
  )
}
