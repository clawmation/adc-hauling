import { z } from 'zod'
import { locales } from '@/i18n/locales'
import { PHOTO_EXTS } from '@/lib/photos/types'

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
    .string()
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
  .string()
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

const contactPref = z.enum(['phone', 'text', 'email'], { error: 'required' satisfies MessageKey })

const isoDate = (d: Date) => d.toISOString().slice(0, 10)

/**
 * The floor is yesterday's UTC date. The browser sets `min` to the local today,
 * so this only stops clearly past dates and never rejects a customer's "today".
 */
export function makeJobSchema(now: () => Date) {
  return z.object({
    description: text(500),
    zip: z
      .string({ error: 'zip' satisfies MessageKey })
      .trim()
      .regex(/^\d{5}$/, { error: 'zip' satisfies MessageKey }),
    preferredDate: z
      .string()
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
  })
}

export const jobSchema = makeJobSchema(() => new Date())

const detailsShape = {
  name: text(100),
  phone,
  email,
  contactPref,
}

const requireEmailForPref = (
  v: { contactPref: string; email: string | null },
  ctx: z.RefinementCtx,
) => {
  if (v.contactPref === 'email' && v.email === null)
    ctx.addIssue({ code: 'custom', path: ['email'], message: 'emailNeeded' satisfies MessageKey })
}

export const detailsSchema = z.object(detailsShape).superRefine(requireEmailForPref)

export const quoteFieldsSchema = z
  .object({ ...jobSchema.shape, ...detailsShape })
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
})

export type QuoteFields = z.infer<typeof quoteFieldsSchema>
export type BusinessAccountFields = z.infer<typeof businessAccountSchema>

const photoNumber = z.number().int().min(0).max(999)
const photoExt = z.enum(PHOTO_EXTS)

/** What the browser asks for before uploading: one signed URL per entry. */
export const photoRequestSchema = z.object({
  n: photoNumber,
  ext: photoExt,
  thumb: z.boolean(),
})

/** What the browser reports after uploading. */
export const photoManifestEntrySchema = z.object({
  n: photoNumber,
  ext: photoExt,
  thumb: z.boolean(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  bytes: z.number().int().min(0).max(MAX_PHOTO_BYTES),
})

export type PhotoManifestEntry = z.infer<typeof photoManifestEntrySchema>

const photoList = <T extends z.ZodType>(item: T, min: number) =>
  z
    .array(item)
    .min(min, { error: 'photosMin' satisfies MessageKey })
    .max(MAX_PHOTOS, { error: 'photosMax' satisfies MessageKey })

export const photoManifestSchema = photoList(photoManifestEntrySchema, 0)

export const startRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    form: z.enum(['quote', 'business_account']),
    locale: z.enum(locales),
    turnstileToken: z.string().min(1),
    website: z.literal(''),
    photos: photoList(photoRequestSchema, 0),
  }),
  z.object({
    action: z.literal('more'),
    quoteId: z.uuid(),
    submitToken: z.string().min(1),
    photos: photoList(photoRequestSchema, 1),
  }),
])

export const submitRequestSchema = z.discriminatedUnion('form', [
  z.object({
    form: z.literal('quote'),
    submitToken: z.string().min(1),
    fields: quoteFieldsSchema,
    photos: photoList(photoManifestEntrySchema, 1),
  }),
  z.object({
    form: z.literal('business_account'),
    submitToken: z.string().min(1),
    fields: businessAccountSchema,
    photos: photoList(photoManifestEntrySchema, 0),
  }),
])

/** Field path (joined with '.') to message key, first message per path. */
export function issuesToFieldErrors(error: z.ZodError): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.')
    if (!(key in out)) out[key] = issue.message as MessageKey
  }
  return out
}
