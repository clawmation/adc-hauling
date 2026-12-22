'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Turnstile } from '@/components/Turnstile'
import { FieldError } from '@/components/quote/FieldError'
import { PhotoPicker } from '@/components/quote/PhotoPicker'
import { usePhotoUploads } from '@/components/quote/usePhotoUploads'
import type { Dictionary } from '@/i18n/get-dictionary'
import { localePath, type Locale } from '@/i18n/locales'
import { businessAccountSchema, issuesToFieldErrors, type MessageKey } from '@/lib/validation/quote'

type Frequency = keyof Dictionary['businessForm']['frequencies']
type Values = {
  company: string
  name: string
  phone: string
  email: string
  siteCount: string
  sites: string
  frequency: Frequency | ''
  material: string
  notes: string
}
type FieldKey = keyof Values | 'photos'
type Errors = Partial<Record<FieldKey, MessageKey>>
type Alert = 'expired' | 'blocked' | 'network'

// Each field and the id of the control that takes focus for it, in the page's order.
const FIELDS: [FieldKey, string][] = [
  ['company', 'b-company'],
  ['name', 'b-name'],
  ['phone', 'b-phone'],
  ['email', 'b-email'],
  ['siteCount', 'b-sitecount'],
  ['sites', 'b-sites'],
  ['frequency', 'b-frequency'],
  ['material', 'b-material'],
  ['photos', 'photos'],
  ['notes', 'b-notes'],
]
const FIELD_KEYS = new Set<string>(FIELDS.map(([k]) => k))

const SUBMIT_TIMEOUT_MS = 30_000
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ''
const FREQUENCIES: Frequency[] = ['one_time', 'weekly', 'every_two_weeks', 'monthly', 'as_needed']

/** `text` with its `{phone}` replaced by a tap-to-call link. */
function withPhone(text: string, phone: { display: string; tel: string }): ReactNode {
  const [before, after = ''] = text.split('{phone}')
  return (
    <>
      {before}
      <a href={`tel:${phone.tel}`}>{phone.display}</a>
      {after}
    </>
  )
}

/** The business account form: one step, photos optional. */
export function BusinessForm({
  locale,
  dict: d,
  photos: photosDict,
  errors: messages,
  phone,
}: {
  locale: Locale
  dict: Dictionary['businessForm']
  photos: Dictionary['quote']['photos']
  errors: Dictionary['formErrors']
  phone: { display: string; tel: string }
}) {
  const router = useRouter()
  const [values, setValues] = useState<Values>({
    company: '',
    name: '',
    phone: '',
    email: '',
    siteCount: '',
    sites: '',
    frequency: '',
    material: '',
    notes: '',
  })
  const [errors, setErrors] = useState<Errors>({})
  const [alert, setAlert] = useState<Alert | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submitLock = useRef(false)
  // the id to focus once the next render is on screen: the first bad field
  const focusId = useRef<string | null>(null)

  const tokenGetter = useRef<(() => Promise<string>) | null>(null)
  const onTurnstileReady = useCallback((getToken: () => Promise<string>) => {
    tokenGetter.current = getToken
  }, [])
  const getTurnstileToken = useCallback(
    () => (tokenGetter.current ? tokenGetter.current() : Promise.reject(new Error('turnstile not ready'))),
    [],
  )
  const uploads = usePhotoUploads({ form: 'business_account', locale, getTurnstileToken })
  const { photos, pending, sessionError, resetSession } = uploads

  useEffect(() => {
    if (!focusId.current) return
    document.getElementById(focusId.current)?.focus()
    focusId.current = null
  })

  // A request that expired, or used every photo number, starts over: its photos go, the text stays.
  // The message is set while rendering, since the reset below clears sessionError.
  if (sessionError === 'expired' && alert !== 'expired') setAlert('expired')
  useEffect(() => {
    if (sessionError === 'expired') resetSession()
  }, [sessionError, resetSession])

  const shownAlert: Alert | null = sessionError === 'turnstile' || sessionError === 'rate_limited' ? 'blocked' : alert
  const failed = photos.filter((p) => p.status === 'failed').length
  const sendDisabled = submitting || pending > 0 || failed > 0

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e))
  }

  const show = (errs: Errors) => {
    setErrors(errs)
    const first = FIELDS.find(([k]) => errs[k])
    if (first) focusId.current = first[1]
  }

  /** The schema's view of the typed values; the count is sent as a number. */
  const fields = () => ({
    company: values.company,
    name: values.name,
    phone: values.phone,
    email: values.email,
    siteCount: values.siteCount.trim() === '' ? undefined : Number(values.siteCount),
    sites: values.sites,
    frequency: values.frequency === '' ? undefined : values.frequency,
    material: values.material,
    notes: values.notes,
  })

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (sendDisabled || submitLock.current) return
    const parsed = businessAccountSchema.safeParse(fields())
    if (!parsed.success) return show(issuesToFieldErrors(parsed.error) as Errors)

    submitLock.current = true
    setSubmitting(true)
    setAlert(null)
    // A start that failed before is tried again from scratch.
    if (sessionError) uploads.retryAll()
    const stop = (next: Alert | null) => {
      submitLock.current = false
      setSubmitting(false)
      // an expired request found while starting keeps its own message
      setAlert((cur) => (cur === 'expired' && next === 'network' ? cur : next))
    }

    let res: Response
    try {
      // With no photos nothing has started the request yet, so it starts here; a start that
      // fails sets sessionError, whose message outranks the generic one.
      const s = await uploads.ensureSession()
      res = await fetch(`/api/quotes/${s.quoteId}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ form: 'business_account', submitToken: s.submitToken, fields: fields(), photos: uploads.manifest() }),
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      })
    } catch {
      return stop('network')
    }

    // The button stays disabled while the next page loads.
    if (res.ok) return router.push(`${localePath(locale, '/quote/sent')}?for=business`)

    const body = (await res.json().catch(() => null)) as { error?: string; fields?: Record<string, MessageKey>; missing?: unknown } | null
    if (res.status === 400 && body?.fields) {
      const known = Object.fromEntries(Object.entries(body.fields).filter(([k]) => FIELD_KEYS.has(k))) as Errors
      if (Object.keys(known).length > 0) {
        stop(null)
        return show(known)
      }
    }
    if (res.status === 409 && Array.isArray(body?.missing)) {
      // Those photos show as failed, with Retry.
      uploads.markMissing(body.missing.filter((n): n is number => typeof n === 'number'))
      return stop(null)
    }
    if (res.status === 401 || res.status === 404 || res.status === 410) {
      resetSession()
      return stop('expired')
    }
    stop('network')
  }

  const err = (key: FieldKey) => (errors[key] ? messages[errors[key]] : null)
  const a11y = (key: FieldKey, id: string) =>
    errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}

  return (
    <form className="card" id="business-form" noValidate onSubmit={onSubmit}>
      <div role="alert">{shownAlert && <p className="form-alert">{withPhone(d[shownAlert], phone)}</p>}</div>

      {/* Nothing can change while the request is sending; any answer but success unlocks it. */}
      <fieldset className="steps-lock" disabled={submitting}>
        <div className="step">
          <div className="field">
            <label htmlFor="b-company">{d.company}</label>
            <input id="b-company" autoComplete="organization" value={values.company} onChange={(e) => set('company', e.target.value)} {...a11y('company', 'b-company')} />
            <FieldError id="b-company-error" message={err('company')} />
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="b-name">{d.name}</label>
              <input id="b-name" autoComplete="name" value={values.name} onChange={(e) => set('name', e.target.value)} {...a11y('name', 'b-name')} />
              <FieldError id="b-name-error" message={err('name')} />
            </div>
            <div className="field">
              <label htmlFor="b-phone">{d.phone}</label>
              <input id="b-phone" type="tel" autoComplete="tel" value={values.phone} onChange={(e) => set('phone', e.target.value)} {...a11y('phone', 'b-phone')} />
              <FieldError id="b-phone-error" message={err('phone')} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="b-email">{d.email}</label>
            <input id="b-email" type="email" autoComplete="email" value={values.email} onChange={(e) => set('email', e.target.value)} {...a11y('email', 'b-email')} />
            <FieldError id="b-email-error" message={err('email')} />
          </div>
          <div className="field">
            <label htmlFor="b-sitecount">{d.siteCount}</label>
            <input
              id="b-sitecount"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={values.siteCount}
              onChange={(e) => set('siteCount', e.target.value)}
              {...a11y('siteCount', 'b-sitecount')}
            />
            <FieldError id="b-sitecount-error" message={err('siteCount')} />
          </div>
          <div className="field">
            <label htmlFor="b-sites">
              {d.sites} <span className="opt">{d.optional}</span>
            </label>
            <textarea id="b-sites" value={values.sites} onChange={(e) => set('sites', e.target.value)} {...a11y('sites', 'b-sites')} />
            <FieldError id="b-sites-error" message={err('sites')} />
          </div>
          <div className="field">
            <label htmlFor="b-frequency">{d.frequency}</label>
            <select id="b-frequency" value={values.frequency} onChange={(e) => set('frequency', e.target.value as Frequency | '')} {...a11y('frequency', 'b-frequency')}>
              <option value="">{d.choose}</option>
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {d.frequencies[f]}
                </option>
              ))}
            </select>
            <FieldError id="b-frequency-error" message={err('frequency')} />
          </div>
          <div className="field">
            <label htmlFor="b-material">
              {d.material} <span className="opt">{d.optional}</span>
            </label>
            <input id="b-material" value={values.material} onChange={(e) => set('material', e.target.value)} {...a11y('material', 'b-material')} />
            <FieldError id="b-material-error" message={err('material')} />
          </div>
          <PhotoPicker
            photos={photos}
            onAdd={(files) => {
              setErrors((e) => (e.photos ? { ...e, photos: undefined } : e))
              if (alert === 'expired') setAlert(null)
              return uploads.add(files)
            }}
            onRemove={uploads.remove}
            onRetry={uploads.retry}
            dict={photosDict}
            required={false}
            error={err('photos')}
          />
          <div className="field">
            <label htmlFor="b-notes">
              {d.notes} <span className="opt">{d.optional}</span>
            </label>
            <textarea id="b-notes" value={values.notes} onChange={(e) => set('notes', e.target.value)} {...a11y('notes', 'b-notes')} />
            <FieldError id="b-notes-error" message={err('notes')} />
          </div>
          <p className="fine">
            {d.privacy} <a href={localePath(locale, '/privacy')}>{d.privacyLink}</a>.
          </p>
          <div role="status">
            {submitting ? (
              <p className="fine">{d.sending}</p>
            ) : pending > 0 ? (
              <p className="fine">{d.waiting.replace('{count}', String(pending))}</p>
            ) : failed > 0 ? (
              <div className="photo-trouble">
                <p className="fine">{photosDict.someFailed}</p>
                <button className="btn btn-quiet" type="button" onClick={uploads.retryAll}>
                  {photosDict.retryAll}
                </button>
              </div>
            ) : null}
          </div>
          <div className="actions">
            <span />
            <button className="btn btn-primary" type="submit" disabled={sendDisabled}>
              {d.send}
            </button>
          </div>
        </div>
      </fieldset>
      <Turnstile siteKey={SITE_KEY} hint={d.turnstileHint} onReady={onTurnstileReady} />
    </form>
  )
}
