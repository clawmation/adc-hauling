import { z } from 'zod'

export const JOB_STATUSES = ['new', 'quoted', 'scheduled', 'done', 'declined'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const JOB_STATUS_NAMES: Record<JobStatus, string> = {
  new: 'New',
  quoted: 'Quoted',
  scheduled: 'Scheduled',
  done: 'Done',
  declined: 'Declined',
}

export function isJobStatus(v: unknown): v is JobStatus {
  return (JOB_STATUSES as readonly unknown[]).includes(v)
}

const MAX_CENTS = 100_000_000

/** The owner's form on a request. Price is typed in dollars ("350", "$1,250.50") and kept in cents; empty is null. */
export const jobSchema = z
  .object({
    status: z.enum(JOB_STATUSES, { error: 'Pick a status.' }),
    price: z.string().trim().transform((s, ctx) => {
      if (s === '') return null
      const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(s)
      const cents = m ? Number(m[1].replaceAll(',', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN
      if (!(cents <= MAX_CENTS)) {
        ctx.addIssue({ code: 'custom', message: 'Enter a price like 350 or 350.50.' })
        return z.NEVER
      }
      return cents
    }),
    date: z.string().trim().transform((s, ctx) => {
      if (s === '') return null
      const d = new Date(`${s}T00:00:00Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
        ctx.addIssue({ code: 'custom', message: 'Pick a date.' })
        return z.NEVER
      }
      return s
    }),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'quoted' && v.price === null) ctx.addIssue({ code: 'custom', path: ['price'], message: 'Add the price you quoted.' })
    if (v.status === 'scheduled' && v.date === null) ctx.addIssue({ code: 'custom', path: ['date'], message: 'Add the pickup date.' })
  })

export type JobFields = z.infer<typeof jobSchema>

/** 35000 as `$350`, 35050 as `$350.50`. */
export function formatPrice(cents: number): string {
  return (cents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  })
}

/** Cents as the price field shows them: `350` or `350.50`. */
export const priceInput = (cents: number | null): string =>
  cents === null ? '' : cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)

/** A calendar date (YYYY-MM-DD) as `Mon, Dec 28`, in the language given. */
export function formatDay(date: string, language = 'en-US'): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(language, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** A moment as `Dec 22, 3:05 PM`, in Houston's time. */
export function formatMoment(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })
}

/** `+17135550100` as `(713) 555-0100`; anything else as it is. */
export const formatPhone = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')
