'use client'
import { useActionState } from 'react'
import { saveJob, type JobState } from '@/app/admin/actions'
import { FieldError } from '@/components/quote/FieldError'
import { JOB_STATUSES, JOB_STATUS_NAMES, priceInput, type JobStatus } from '@/lib/admin/jobs'

type Job = { status: JobStatus; priceCents: number | null; date: string | null }

/** The owner's status, price and date for a request. What was typed stays after an error. */
export function JobForm({ id, job }: { id: string; job: Job }) {
  type State = JobState & { typed: FormData | null }
  const [state, action, pending] = useActionState<State, FormData>(
    async (prev, form) => ({ ...(await saveJob(id, { saved: prev.saved, errors: prev.errors }, form)), typed: form }),
    { saved: false, errors: {}, typed: null },
  )
  const typed = (name: string, stored: string) => (state.typed ? String(state.typed.get(name) ?? '') : stored)
  const { errors } = state
  const a11y = (key: 'price' | 'date') => (errors[key] ? { 'aria-invalid': true as const, 'aria-describedby': `${key}-error` } : {})
  return (
    <form className="card step" action={action}>
      <h2>Quote and pickup</h2>
      <fieldset className="field">
        <legend>Status</legend>
        <div className="choice">
          {JOB_STATUSES.map((s) => (
            <label key={s}>
              <input type="radio" name="status" value={s} defaultChecked={typed('status', job.status) === s} />
              {JOB_STATUS_NAMES[s]}
            </label>
          ))}
        </div>
        <FieldError id="status-error" message={errors.status} />
      </fieldset>
      <div className="row">
        <div className="field">
          <label htmlFor="price">Price in dollars</label>
          <input id="price" name="price" inputMode="decimal" autoComplete="off" defaultValue={typed('price', priceInput(job.priceCents))} {...a11y('price')} />
          <FieldError id="price-error" message={errors.price} />
        </div>
        <div className="field">
          <label htmlFor="date">Pickup date</label>
          <input id="date" name="date" type="date" defaultValue={typed('date', job.date ?? '')} {...a11y('date')} />
          <FieldError id="date-error" message={errors.date} />
        </div>
      </div>
      <div role="alert">{errors.form && <p className="form-alert">{errors.form}</p>}</div>
      <div className="actions">
        <p className="fine" role="status">{pending ? 'Saving…' : state.saved ? 'Saved.' : ''}</p>
        <button className="btn btn-primary" type="submit" disabled={pending}>Save</button>
      </div>
    </form>
  )
}
