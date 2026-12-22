import 'server-only'
import type { QuoteKind, QuoteRow } from '../quotes-repo'
import { escapeHtml, oneLine } from './escape'
import type { OutgoingEmail } from './types'

/** How long the photo links in the owner email work: 30 days. */
export const PHOTO_LINK_SECONDS = 2_592_000

/** One photo, by its number, with signed links to the full-size file and its thumbnail if it has one. */
export type EmailPhoto = { n: number; fullUrl: string; thumbUrl: string | null }

const KIND: Record<QuoteKind, string> = { home: 'Home', business: 'Business', business_account: 'Business account' }
const LANGUAGE: Record<QuoteRow['locale'], string> = { en: 'English', es: 'Spanish', vi: 'Vietnamese' }
const CONTACT: Record<NonNullable<QuoteRow['contactPref']>, string> = { text: 'Text', call: 'Call', email: 'Email' }
const FREQUENCY: Record<NonNullable<QuoteRow['frequency']>, string> = {
  one_time: 'One time',
  weekly: 'Weekly',
  every_two_weeks: 'Every two weeks',
  monthly: 'Monthly',
  as_needed: 'As needed',
}

// Only values of these shapes become a tel: or mailto: link; anything else is shown as text.
const TEL = /^\+?\d{7,15}$/
const EMAIL = /^[\w.+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/

const C = { navy: '#04214e', ink: '#0b141b', muted: '#56606a', line: '#d6e5f3', blue: '#0568c8', paper: '#fdfefe' }

const multiline = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>')
const link = (href: string, label: string) =>
  `<a href="${escapeHtml(href)}" style="color:${C.blue};">${escapeHtml(label)}</a>`

/** `+15555550100` as `(555) 555-0100`; anything else as it is. */
const phoneDisplay = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')

/** `2026-12-26` as `Sat, Dec 26, 2026`. */
function dateDisplay(d: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d
  const opts = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' } as const
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', opts)
}

type Field = { label: string; text: string; html: string }

/** The filled-in fields, in the owner's reading order; business fields come last. */
function fields(q: QuoteRow): Field[] {
  const f = (label: string, text: string | null | undefined, html?: string): Field | null =>
    text ? { label, text, html: html ?? multiline(text) } : null
  return [
    f('Type', KIND[q.kind]),
    f('Name', q.name),
    q.phone ? f('Phone', phoneDisplay(q.phone), TEL.test(q.phone) ? link(`tel:${q.phone}`, phoneDisplay(q.phone)) : undefined) : null,
    q.email ? f('Email', q.email, EMAIL.test(q.email) ? link(`mailto:${q.email}`, q.email) : undefined) : null,
    f('Best way to reach', q.contactPref && CONTACT[q.contactPref]),
    f('ZIP', q.zip),
    f('Address', q.address),
    f('Preferred date', q.preferredDate && dateDisplay(q.preferredDate)),
    // a business account's "What kind of material" is stored as the description
    f(q.kind === 'business_account' ? 'Material' : 'Description', q.description),
    f('Company', q.company),
    f('Number of sites', q.siteCount === null ? null : String(q.siteCount)),
    f('Site addresses', q.sites),
    f('How often', q.frequency && FREQUENCY[q.frequency]),
    f('Notes', q.notes),
  ].filter((x): x is Field => x !== null)
}

/** The owner's email for a request: every field, photo thumbnails inline, and a signed link to each full-size photo. */
export function renderOwnerEmail(q: QuoteRow, photos: EmailPhoto[], o: { from: string; to: string }): OutgoingEmail {
  const subject = oneLine(
    q.kind === 'business_account'
      ? `Business account: ${[q.company, q.name].filter(Boolean).join(', ')}`
      : `Quote request: ${[KIND[q.kind], q.zip, q.name].filter(Boolean).join(', ')}`,
  )
  const language = `Language: ${LANGUAGE[q.locale]}`
  const rows = fields(q)
  // Labels count the photos from 1, in order; content ids use the photo number, which is unique.
  const labelled = photos.map((p, i) => ({ ...p, label: `Photo ${i + 1}`, file: `photo-${i + 1}.jpg` }))
  const thumbs = labelled.filter((p) => p.thumbUrl !== null)
  const linkNote = `The photo links work for ${PHOTO_LINK_SECONDS / 86_400} days.`

  const text = [
    subject,
    language,
    '',
    ...rows.map((r) => `${r.label}: ${r.text}`),
    '',
    photos.length === 0 ? 'Photos: none' : `Photos (${photos.length}):`,
    ...labelled.map((p) => `${p.label}: ${p.fullUrl}`),
    ...(photos.length > 0 ? [linkNote] : []),
    '',
    `Request ${q.id}`,
  ].join('\n')

  const cell = `padding:10px 0;border-top:1px solid ${C.line};vertical-align:top;`
  const tableRows = rows
    .map(
      (r) =>
        `<tr><th scope="row" style="${cell}padding-right:16px;text-align:left;font-weight:500;color:${C.navy};white-space:nowrap;">${r.label}</th>` +
        `<td style="${cell}word-break:break-word;">${r.html}</td></tr>`,
    )
    .join('\n')
  const grid = thumbs
    .map(
      (p) =>
        `<a href="${escapeHtml(p.fullUrl)}" style="display:inline-block;margin:0 8px 8px 0;vertical-align:top;">` +
        `<img src="cid:photo-${p.n}" width="200" alt="${p.label}" style="display:block;width:200px;max-width:100%;height:auto;border:0;"></a>`,
    )
    .join('')
  const openLinks = labelled
    .filter((p) => p.thumbUrl === null)
    .map((p) => `<p style="margin:0 0 8px;">${link(p.fullUrl, `${p.label} (open)`)}</p>`)
    .join('\n')
  const small = `margin:16px 0 0;font-size:14px;color:${C.muted};`

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};">
<div style="max-width:600px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:${C.ink};">
<h1 style="margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:500;color:${C.navy};">${escapeHtml(subject)}</h1>
<p style="margin:0 0 24px;color:${C.muted};">${language}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
${tableRows}
</table>
<h2 style="margin:32px 0 12px;font-size:18px;line-height:1.3;font-weight:500;color:${C.navy};">${photos.length === 0 ? 'Photos: none' : `Photos (${photos.length})`}</h2>
${grid ? `<div>${grid}</div>` : ''}
${openLinks}
${photos.length > 0 ? `<p style="${small}">${linkNote}</p>` : ''}
<p style="${small}margin-top:32px;">Request ${escapeHtml(q.id)}</p>
</div>
</body>
</html>
`

  const attachments = thumbs.map((p) => ({ path: p.thumbUrl!, filename: p.file, contentId: `photo-${p.n}` }))
  return {
    to: o.to,
    from: o.from,
    replyTo: q.email ? oneLine(q.email) : undefined,
    subject,
    html,
    text,
    attachments: attachments.length > 0 ? attachments : undefined,
    // One key per claimed attempt: notifyQuote never sends this email again once it is sent.
    idempotencyKey: `quote-owner/${q.id}/${q.notifyAttempts}`,
  }
}
