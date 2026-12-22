'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Turnstile } from '@/components/Turnstile'
import type { Dictionary } from '@/i18n/get-dictionary'
import { localePath, type Locale } from '@/i18n/locales'
import { detailsSchema, issuesToFieldErrors, jobSchema, localIsoDate, type MessageKey } from '@/lib/validation/quote'
import { FieldError } from './FieldError'
import { PhotoPicker } from './PhotoPicker'
import { usePhotoUploads } from './usePhotoUploads'

type Kind = 'home' | 'business'
type ContactPref = 'text' | 'call' | 'email'
type Values = {
  kind: Kind
  description: string
  zip: string
  preferredDate: string
  name: string
  phone: string
  email: string
  address: string
  contactPref: ContactPref
}
type FieldKey = keyof Values | 'photos'
type Errors = Partial<Record<FieldKey, MessageKey>>
type Alert = 'expired' | 'blocked' | 'network'

// Each field and the id of the control that takes focus for it, in the page's order.
const STEP1: [FieldKey, string][] = [
  ['kind', 'kind-home'],
  ['photos', 'photos'],
  ['description', 'items'],
  ['zip', 'zip'],
  ['preferredDate', 'date'],
]
const STEP2: [FieldKey, string][] = [
  ['name', 'name'],
  ['phone', 'phone'],
  ['email', 'email'],
  ['address', 'addr'],
  ['contactPref', 'contact-text'],
]
const FIELD_KEYS = new Set<string>([...STEP1, ...STEP2].map(([k]) => k))

const SUBMIT_TIMEOUT_MS = 30_000
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ''

const noSubscribe = () => () => {}
const localToday = () => localIsoDate(new Date())
const noServerDate = () => undefined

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

/** The two-step quote form: the job and its photos, then how to reach the customer. */
export function QuoteForm({
  locale,
  dict: d,
  errors: messages,
  initialKind,
  phone,
}: {
  locale: Locale
  dict: Dictionary['quote']
  errors: Dictionary['formErrors']
  initialKind: Kind
  phone: { display: string; tel: string }
}) {
  const router = useRouter()
  const [step, setStep] = useState<1 | 2>(1)
  const [values, setValues] = useState<Values>({
    kind: initialKind,
    description: '',
    zip: '',
    preferredDate: '',
    name: '',
    phone: '',
    email: '',
    address: '',
    contactPref: 'text',
  })
  const [errors, setErrors] = useState<Errors>({})
  const [alert, setAlert] = useState<Alert | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const submitLock = useRef(false)
  // the id to focus once the next render is on screen: a step's heading or the first bad field
  const focusId = useRef<string | null>(null)
  // the browser's own today; the server's render has no date, so `min` is left off until hydration
  const today = useSyncExternalStore(noSubscribe, localToday, noServerDate)

  const tokenGetter = useRef<(() => Promise<string>) | null>(null)
  const onTurnstileReady = useCallback((getToken: () => Promise<string>) => {
    tokenGetter.current = getToken
  }, [])
  const getTurnstileToken = useCallback(
    () => (tokenGetter.current ? tokenGetter.current() : Promise.reject(new Error('turnstile not ready'))),
    [],
  )
  const uploads = usePhotoUploads({ form: 'quote', locale, getTurnstileToken })
  const { photos, pending, sessionError, resetSession } = uploads

  useEffect(() => {
    if (!focusId.current) return
    document.getElementById(focusId.current)?.focus()
    focusId.current = null
  })

  const goTo = (s: 1 | 2) => {
    setStep(s)
    focusId.current = `step${s}-heading`
  }

  // A request that expired, or used every photo number, starts over: its photos go, the text stays,
  // and the form goes back to step 1, where the photos are added again (as for an expired submit).
  // The message is set while rendering, since the reset below clears sessionError.
  if (sessionError === 'expired' && alert !== 'expired') setAlert('expired')
  useEffect(() => {
    if (sessionError !== 'expired') return
    resetSession()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the same reset as resetSession's, and as an expired submit's
    if (step === 2) goTo(1)
  }, [sessionError, resetSession, step])

  const shownAlert: Alert | null = sessionError === 'turnstile' || sessionError === 'rate_limited' ? 'blocked' : alert
  const failed = photos.filter((p) => p.status === 'failed').length
  const sendDisabled = submitting || pending > 0 || failed > 0

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e))
  }

  /** Shows the errors, on the step of the first one, and focuses that field. */
  const show = (errs: Errors) => {
    setErrors(errs)
    for (const [s, fields] of [[1, STEP1], [2, STEP2]] as const) {
      const first = fields.find(([k]) => errs[k])
      if (first) {
        setStep(s)
        focusId.current = first[1]
        return
      }
    }
  }

  const step1Errors = (): Errors => {
    const errs: Errors = {}
    if (!photos.some((p) => p.status !== 'rejected')) errs.photos = 'photosMin'
    const job = jobSchema.safeParse({ description: values.description, zip: values.zip, preferredDate: values.preferredDate })
    return job.success ? errs : { ...errs, ...issuesToFieldErrors(job.error) }
  }

  const step2Errors = (): Errors => {
    const { name, phone, email, address, contactPref } = values
    const details = detailsSchema.safeParse({ name, phone, email, address, contactPref })
    return details.success ? {} : issuesToFieldErrors(details.error)
  }

  const onContinue = () => {
    const errs = step1Errors()
    if (Object.keys(errs).length > 0) return show(errs)
    setErrors({})
    goTo(2)
  }

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (step === 1) return onContinue()
    if (sendDisabled || submitLock.current) return
    const errs = { ...step1Errors(), ...step2Errors() }
    if (Object.keys(errs).length > 0) return show(errs)

    submitLock.current = true
    setSubmitting(true)
    setAlert(null)
    const stop = (next: Alert | null) => {
      submitLock.current = false
      setSubmitting(false)
      setAlert(next)
    }

    let res: Response
    try {
      // The photos already started the request, so this rarely calls out; a start that fails
      // here sets sessionError, whose message outranks this one.
      const s = await uploads.ensureSession()
      res = await fetch(`/api/quotes/${s.quoteId}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ form: 'quote', submitToken: s.submitToken, fields: values, photos: uploads.manifest() }),
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      })
    } catch {
      return stop('network')
    }

    // The button stays disabled while the next page loads.
    if (res.ok) return router.push(localePath(locale, '/quote/sent'))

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
      stop('expired')
      return goTo(1)
    }
    stop('network')
  }

  const err = (key: FieldKey) => (errors[key] ? messages[errors[key]] : null)
  const a11y = (key: FieldKey, id: string) =>
    errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}

  return (
    <form className="card" id="quote" noValidate onSubmit={onSubmit}>
      <ol className="steps">
        <li aria-current={step === 1 ? 'step' : undefined}>{d.stepJob}</li>
        <li aria-current={step === 2 ? 'step' : undefined}>{d.stepDetails}</li>
      </ol>
      <div role="alert">{shownAlert && <p className="form-alert">{withPhone(d[shownAlert], phone)}</p>}</div>

      {/* Nothing can change while the request is sending; any answer but success unlocks it. */}
      <fieldset className="steps-lock" disabled={submitting}>
        <div className="step" id="step1" hidden={step !== 1}>
          <h2 id="step1-heading" tabIndex={-1}>{d.jobHeading}</h2>
          <fieldset className="field">
            <legend>{d.kind}</legend>
            <div className="choice">
              <label>
                <input type="radio" id="kind-home" name="kind" value="home" checked={values.kind === 'home'} onChange={() => set('kind', 'home')} />
                {d.kindHome}
              </label>
              <label>
                <input type="radio" name="kind" value="business" checked={values.kind === 'business'} onChange={() => set('kind', 'business')} />
                {d.kindBusiness}
              </label>
            </div>
        </fieldset>
        <PhotoPicker
          photos={photos}
          onAdd={(files) => {
            setErrors((e) => (e.photos ? { ...e, photos: undefined } : e))
            if (alert === 'expired') setAlert(null)
            return uploads.add(files)
          }}
          onRemove={uploads.remove}
          onRetry={uploads.retry}
          dict={d.photos}
          required
          error={err('photos')}
        />
        <div className="field">
          <label htmlFor="items">{d.description}</label>
          <textarea id="items" value={values.description} onChange={(e) => set('description', e.target.value)} {...a11y('description', 'items')} />
          <FieldError id="items-error" message={err('description')} />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="zip">{d.zip}</label>
            <input id="zip" inputMode="numeric" autoComplete="postal-code" value={values.zip} onChange={(e) => set('zip', e.target.value)} {...a11y('zip', 'zip')} />
            <FieldError id="zip-error" message={err('zip')} />
          </div>
          <div className="field">
            <label htmlFor="date">
              {d.date} <span className="opt">{d.optional}</span>
            </label>
            <input id="date" type="date" min={today} value={values.preferredDate} onChange={(e) => set('preferredDate', e.target.value)} {...a11y('preferredDate', 'date')} />
            <FieldError id="date-error" message={err('preferredDate')} />
          </div>
        </div>
        <div className="actions">
          <span />
          <button className="btn btn-primary" type="button" onClick={onContinue}>
            {d.continue}
          </button>
        </div>
      </div>

      <div className="step" id="step2" hidden={step !== 2}>
        <h2 id="step2-heading" tabIndex={-1}>{d.detailsHeading}</h2>
        <div className="row">
          <div className="field">
            <label htmlFor="name">{d.name}</label>
            <input id="name" autoComplete="name" value={values.name} onChange={(e) => set('name', e.target.value)} {...a11y('name', 'name')} />
            <FieldError id="name-error" message={err('name')} />
          </div>
          <div className="field">
            <label htmlFor="phone">{d.phone}</label>
            <input id="phone" type="tel" autoComplete="tel" value={values.phone} onChange={(e) => set('phone', e.target.value)} {...a11y('phone', 'phone')} />
            <FieldError id="phone-error" message={err('phone')} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="email">
            {d.email} <span className="opt">{d.optional}</span>
          </label>
          <input id="email" type="email" autoComplete="email" value={values.email} onChange={(e) => set('email', e.target.value)} {...a11y('email', 'email')} />
          <FieldError id="email-error" message={err('email')} />
        </div>
        <div className="field">
          <label htmlFor="addr">
            {d.address} <span className="opt">{d.optional}</span>
          </label>
          <input id="addr" autoComplete="street-address" value={values.address} onChange={(e) => set('address', e.target.value)} {...a11y('address', 'addr')} />
          <FieldError id="addr-error" message={err('address')} />
        </div>
        <fieldset className="field" {...(errors.contactPref ? { 'aria-describedby': 'contact-error' } : {})}>
          <legend>{d.contactPref}</legend>
          <div className="choice">
            {(
              [
                ['text', d.contactText],
                ['call', d.contactCall],
                ['email', d.contactEmail],
              ] as const
            ).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  id={`contact-${value}`}
                  name="contact"
                  value={value}
                  checked={values.contactPref === value}
                  onChange={() => set('contactPref', value)}
                />
                {label}
              </label>
            ))}
          </div>
          <FieldError id="contact-error" message={err('contactPref')} />
        </fieldset>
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
              <p className="fine">{d.photos.someFailed}</p>
              <button className="btn btn-quiet" type="button" onClick={uploads.retryAll}>
                {d.photos.retryAll}
              </button>
            </div>
          ) : null}
        </div>
        <div className="actions">
          <button className="btn btn-quiet" type="button" onClick={() => goTo(1)}>
            {d.back}
          </button>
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
