import { z } from 'zod'
import { locales } from '@/i18n/locales'
import { MAX_PHOTO_N, PHOTO_EXTS } from '@/lib/photos/types'

export type MessageKey =
  | 'required'
  | 'zip'
  | 'phone'
  | 'email'
  | 'emailNeeded'
  | 'tooLong'
  | 'date'
  | 'photosMin'
  | 'photosMax'
  | 'siteCount'

export const MESSAGE_KEYS: ReadonlySet<string> = new Set<MessageKey>([
  'required', 'zip', 'phone', 'email', 'emailNeeded', 'tooLong', 'date',
  'photosMin', 'photosMax', 'siteCount',
])

const REQ = { error: 'required' satisfies MessageKey }

const MAX_PHOTOS = 10
const MAX_PHOTO_BYTES = 15728640

/** Trim, normalize to NFC, then check length in code points. */
const text = (max: number, required = true) =>
  z
    .string({ error: 'required' satisfies MessageKey })
    .transform((s) => s.normalize('NFC').trim())
    .pipe(
      z.string().superRefine((s, ctx) => {
        if (required && s === '') ctx.addIssue({ code: 'custom', message: 'required' satisfies MessageKey })
        else if ([...s].length > max) ctx.addIssue({ code: 'custom', message: 'tooLong' satisfies MessageKey })
      }),
    )

/** Optional text: missing counts as empty. */
const optionalText = (max: number) =>
  z
    .string(REQ)
    .optional()
    .transform((s) => s ?? '')
    .pipe(text(max, false))

/** E.164 `+1XXXXXXXXXX` from 10 digits, or 11 starting with 1. */
const phone = z
  .string({ error: 'phone' satisfies MessageKey })
  .transform((s) => s.replace(/\D/g, ''))
  .pipe(
    z.string().transform((d, ctx) => {
      if (d.length === 10) return `+1${d}`
      if (d.length === 11 && d.startsWith('1')) return `+${d}`
      ctx.addIssue({ code: 'custom', message: 'phone' satisfies MessageKey })
      return z.NEVER
    }),
  )

/** Empty means not given (null). A given email must be valid. */
const email = z
  .string(REQ)
  .optional()
  .transform((s, ctx) => {
    const v = (s ?? '').trim()
    if (v === '') return null
    if (!z.email().safeParse(v).success) {
      ctx.addIssue({ code: 'custom', message: 'email' satisfies MessageKey })
      return z.NEVER
    }
    return v
  })

const contactPref = z.enum(['text', 'call', 'email'], REQ)

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/** The browser's own calendar date as YYYY-MM-DD: the date picker's `min`, never the UTC date. */
export function localIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * The floor is yesterday's UTC date. The browser sets `min` to the local today,
 * so this only stops clearly past dates and never rejects a customer's "today".
 */
export function makeJobSchema(now: () => Date) {
  return z.object({
    description: optionalText(500),
    zip: z
      .string({ error: 'zip' satisfies MessageKey })
      .trim()
      .regex(/^\d{5}$/, { error: 'zip' satisfies MessageKey }),
    preferredDate: z
      .string(REQ)
      .optional()
      .transform((s, ctx) => {
        const v = (s ?? '').trim()
        if (v === '') return undefined
        const floor = isoDate(new Date(now().getTime() - 86_400_000))
        const real = /^\d{4}-\d{2}-\d{2}$/.test(v) && isoDate(new Date(`${v}T00:00:00Z`)) === v
        if (!real || v < floor) {
          ctx.addIssue({ code: 'custom', message: 'date' satisfies MessageKey })
          return z.NEVER
        }
        return v
      }),
  }, REQ)
}

export const jobSchema = makeJobSchema(() => new Date())

/** Name and phone are required, so there is always a way to reach the customer. */
const detailsShape = {
  name: text(100),
  phone,
  email,
  address: optionalText(200),
  contactPref,
}

const requireEmailForPref = (
  v: { contactPref: string; email: string | null },
  ctx: z.RefinementCtx,
) => {
  if (v.contactPref === 'email' && v.email === null)
    ctx.addIssue({ code: 'custom', path: ['email'], message: 'emailNeeded' satisfies MessageKey })
}

export const detailsSchema = z.object(detailsShape, REQ).superRefine(requireEmailForPref)

/** "This is for": the quote form's kind. Business accounts have their own form. */
const quoteKind = z.enum(['home', 'business'], REQ)

export const quoteFieldsSchema = z
  .object({ kind: quoteKind, ...jobSchema.shape, ...detailsShape }, REQ)
  .superRefine(requireEmailForPref)

export const businessAccountSchema = z.object({
  company: text(120),
  name: text(100),
  phone,
  email: email.refine((v) => v !== null, { error: 'emailNeeded' satisfies MessageKey }),
  address: optionalText(200),
  siteCount: z
    .number({ error: 'siteCount' satisfies MessageKey })
    .int({ error: 'siteCount' satisfies MessageKey })
    .min(1, { error: 'siteCount' satisfies MessageKey })
    .max(50, { error: 'siteCount' satisfies MessageKey }),
  sites: optionalText(1000),
  frequency: z.enum(['one_time', 'weekly', 'every_two_weeks', 'monthly', 'as_needed'], {
    error: 'required' satisfies MessageKey,
  }),
  material: optionalText(300),
  notes: optionalText(1000),
}, REQ)

/** A pickup asked for from a business account: the company and the site's address come from the account. */
export const pickupSchema = z.object({
  siteId: z.uuid(REQ),
  description: jobSchema.shape.description,
  preferredDate: jobSchema.shape.preferredDate,
}, REQ)

/** What a business customer can change about its account. */
export const companyDetailsSchema = businessAccountSchema.pick({ name: true, phone: true, email: true, frequency: true })

export const siteSchema = z.object({ address: text(200) }, REQ)

export type CompanyDetails = z.infer<typeof companyDetailsSchema>
export type QuoteFields = z.infer<typeof quoteFieldsSchema>
export type BusinessAccountFields = z.infer<typeof businessAccountSchema>

const photoNumber = z.number(REQ).int(REQ).min(0, REQ).max(MAX_PHOTO_N, REQ)
const photoExt = z.enum(PHOTO_EXTS, REQ)

/**
 * What the browser asks for before uploading: one signed URL per entry. It sends no photo
 * number; the server assigns them from the request's reserved slots.
 */
export const photoRequestSchema = z.object({
  ext: photoExt,
  thumb: z.boolean(REQ),
}, REQ)

/** What the browser reports after uploading. */
export const photoManifestEntrySchema = z.object({
  n: photoNumber,
  ext: photoExt,
  thumb: z.boolean(REQ),
  width: z.number(REQ).int(REQ).positive(REQ).nullable(),
  height: z.number(REQ).int(REQ).positive(REQ).nullable(),
  bytes: z.number(REQ).int(REQ).min(0, REQ).max(MAX_PHOTO_BYTES, REQ),
}, REQ)

export type PhotoManifestEntry = z.infer<typeof photoManifestEntrySchema>

const photoList = <T extends z.ZodType>(item: T, min: number) =>
  z
    .array(item, REQ)
    .min(min, { error: 'photosMin' satisfies MessageKey })
    .max(MAX_PHOTOS, { error: 'photosMax' satisfies MessageKey })

export const photoManifestSchema = photoList(photoManifestEntrySchema, 0)

export const startRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start', REQ),
    form: z.enum(['quote', 'business_account', 'pickup'], REQ),
    locale: z.enum(locales, REQ),
    website: z.literal('', REQ),
    photos: photoList(photoRequestSchema, 0),
  }, REQ),
  z.object({
    action: z.literal('more', REQ),
    quoteId: z.uuid(REQ),
    submitToken: z.string(REQ).min(1, REQ),
    photos: photoList(photoRequestSchema, 1),
  }, REQ),
], REQ)

export const submitRequestSchema = z.discriminatedUnion('form', [
  z.object({
    form: z.literal('quote', REQ),
    submitToken: z.string(REQ).min(1, REQ),
    fields: quoteFieldsSchema,
    photos: photoList(photoManifestEntrySchema, 0),
  }, REQ),
  z.object({
    form: z.literal('business_account', REQ),
    submitToken: z.string(REQ).min(1, REQ),
    fields: businessAccountSchema,
    photos: photoList(photoManifestEntrySchema, 0),
  }, REQ),
  z.object({
    form: z.literal('pickup', REQ),
    submitToken: z.string(REQ).min(1, REQ),
    fields: pickupSchema,
    photos: photoList(photoManifestEntrySchema, 0),
  }, REQ),
], REQ)

/** Field path (joined with '.') to message key, first message per path. */
export function issuesToFieldErrors(error: z.ZodError): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.')
    if (!(key in out)) out[key] = MESSAGE_KEYS.has(issue.message) ? (issue.message as MessageKey) : 'required'
  }
  return out
}
