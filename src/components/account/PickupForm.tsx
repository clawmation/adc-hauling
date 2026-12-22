'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { FieldError } from '@/components/quote/FieldError'
import { PhotoPicker } from '@/components/quote/PhotoPicker'
import { usePhotoUploads } from '@/components/quote/usePhotoUploads'
import type { Dictionary } from '@/i18n/get-dictionary'
import { localePath, type Locale } from '@/i18n/locales'
import { issuesToFieldErrors, localIsoDate, pickupSchema, type MessageKey } from '@/lib/validation/quote'

type Values = { siteId: string; description: string; preferredDate: string }
type Errors = Partial<Record<keyof Values, MessageKey>>
type Alert = 'expired' | 'blocked' | 'network'

const FIELDS: [keyof Values, string][] = [['siteId', 'site'], ['description', 'items'], ['preferredDate', 'date']]
const SUBMIT_TIMEOUT_MS = 30_000
const noSubscribe = () => () => {}

/** A pickup at one of the company's sites: the quote form's photos and job fields, sent as `pickup`. */
export function PickupForm({
  locale,
  sites,
  text: t,
  quote: q,
  errors: messages,
  phone,
}: {
  locale: Locale
  sites: { id: string; address: string }[]
  text: Dictionary['account']['pickup']
  quote: Dictionary['quote']
  errors: Dictionary['formErrors']
  phone: { display: string; tel: string }
}) {
  const router = useRouter()
  const [values, setValues] = useState<Values>({ siteId: sites.length === 1 ? sites[0].id : '', description: '', preferredDate: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [alert, setAlert] = useState<Alert | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const lock = useRef(false)
  const today = useSyncExternalStore(noSubscribe, () => localIsoDate(new Date()), () => undefined)
  // people here are signed in, so there is no bot field to read
  const honeypot = useRef<HTMLInputElement>(null)
  const uploads = usePhotoUploads({ form: 'pickup', locale, honeypot })
  const { photos, pending, sessionError, resetSession } = uploads

  if (sessionError === 'expired' && alert !== 'expired') setAlert('expired')
  useEffect(() => {
    if (sessionError !== 'expired') return
    resetSession()
    // Logged out in the meantime? The page checks again and goes to the login.
    router.refresh()
  }, [sessionError, resetSession, router])

  const shown: Alert | null = sessionError === 'rate_limited' ? 'blocked' : alert
  const failed = photos.filter((p) => p.status === 'failed').length
  const sendDisabled = submitting || pending > 0 || failed > 0

  const set = (key: keyof Values, value: string) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }
  const show = (errs: Errors) => {
    setErrors(errs)
    const first = FIELDS.find(([key]) => errs[key])
    if (first) document.getElementById(first[1])?.focus()
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (sendDisabled || lock.current) return
    const parsed = pickupSchema.safeParse(values)
    if (!parsed.success) return show(issuesToFieldErrors(parsed.error))

    lock.current = true
    setSubmitting(true)
    setAlert(null)
    const stop = (next: Alert | null) => {
      lock.current = false
      setSubmitting(false)
      setAlert(next)
    }
    let res: Response
    try {
      const s = await uploads.ensureSession()
      res = await fetch(`/api/quotes/${s.quoteId}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ form: 'pickup', submitToken: s.submitToken, fields: values, photos: uploads.manifest() }),
        signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
      })
    } catch {
      return stop('network')
    }
    // The button stays disabled while the next page loads.
    if (res.ok) return router.push(`${localePath(locale, '/account')}?sent`)

    const body = (await res.json().catch(() => null)) as { fields?: Record<string, MessageKey>; missing?: unknown } | null
    if (res.status === 409 && Array.isArray(body?.missing)) {
      uploads.markMissing(body.missing.filter((n): n is number => typeof n === 'number'))
      return stop(null)
    }
    if (res.status === 401 || res.status === 404 || res.status === 410) {
      resetSession()
      stop('expired')
      return router.refresh()
    }
    if (res.status === 400 && body?.fields && FIELDS.some(([key]) => body.fields![key])) {
      stop(null)
      show(body.fields)
      // The site was removed in another tab: load the list again.
      return router.refresh()
    }
    stop('network')
  }

  const err = (key: keyof Values) => (errors[key] ? messages[errors[key]] : null)
  const a11y = (key: keyof Values, id: string) =>
    errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : {}
  const [before, after = ''] = shown ? q[shown].split('{phone}') : ['']

  return (
    <form className="card" noValidate onSubmit={onSubmit}>
      <div role="alert">
        {shown && <p className="form-alert">{before}<a href={`tel:${phone.tel}`}>{phone.display}</a>{after}</p>}
      </div>
      <fieldset className="steps-lock" disabled={submitting}>
        <div className="step">
          <div className="field">
            <label htmlFor="site">{t.site}</label>
            <select id="site" value={values.siteId} onChange={(e) => set('siteId', e.target.value)} {...a11y('siteId', 'site')}>
              <option value="" disabled>{t.siteChoose}</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.address}</option>)}
            </select>
            <FieldError id="site-error" message={err('siteId')} />
          </div>
          <PhotoPicker
            photos={photos}
            onAdd={(files) => {
              if (alert === 'expired') setAlert(null)
              return uploads.add(files)
            }}
            onRemove={uploads.remove}
            onRetry={uploads.retry}
            dict={q.photos}
          />
          <div className="field">
            <label htmlFor="items">{q.description} <span className="opt">{q.optional}</span></label>
            <textarea id="items" value={values.description} onChange={(e) => set('description', e.target.value)} {...a11y('description', 'items')} />
            <FieldError id="items-error" message={err('description')} />
          </div>
          <div className="field">
            <label htmlFor="date">{q.date} <span className="opt">{q.optional}</span></label>
            <input id="date" type="date" min={today} value={values.preferredDate} onChange={(e) => set('preferredDate', e.target.value)} {...a11y('preferredDate', 'date')} />
            <FieldError id="date-error" message={err('preferredDate')} />
          </div>
          <div role="status">
            {submitting ? (
              <p className="fine">{q.sending}</p>
            ) : pending > 0 ? (
              <p className="fine">{q.waiting.replace('{count}', String(pending))}</p>
            ) : failed > 0 ? (
              <div className="photo-trouble">
                <p className="fine">{q.photos.someFailed}</p>
                <button className="btn btn-quiet" type="button" onClick={uploads.retryAll}>{q.photos.retryAll}</button>
              </div>
            ) : null}
          </div>
          <div className="actions">
            <span />
            <button className="btn btn-primary" type="submit" disabled={sendDisabled}>{t.send}</button>
          </div>
        </div>
      </fieldset>
    </form>
  )
}
