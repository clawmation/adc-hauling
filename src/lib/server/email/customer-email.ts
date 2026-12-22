import 'server-only'
import { site } from '@/config/site'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { QuoteRow } from '../quotes-repo'
import { escapeHtml, oneLine } from './escape'
import type { OutgoingEmail } from './types'

/**
 * The customer's confirmation, in the language they used on the site, or null when they
 * gave no email. `t.reach` holds `{phone}`, where the phone number goes, shown as
 * `phone.display` and linked to `phone.tel` (E.164, with the +1).
 */
export function renderCustomerEmail(
  q: QuoteRow,
  t: Dictionary['email'],
  o: { from: string; replyTo: string; phone: { display: string; tel: string } },
): OutgoingEmail | null {
  if (!q.email) return null
  const subject = oneLine(t.subject)
  const phoneLink = `<a href="${escapeHtml(`tel:${o.phone.tel}`)}" style="color:#0568c8;">${escapeHtml(o.phone.display)}</a>`
  const p = (inner: string) => `<p style="margin:0 0 16px;">${inner}</p>`

  const reach = t.reach.replace('{phone}', () => o.phone.display)
  const text = [t.greeting, t.received, t.next, reach, `${t.signoff}\n${site.name}`].join('\n\n')
  const html = `<!doctype html>
<html lang="${q.locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#fdfefe;">
<div style="max-width:600px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#0b141b;">
<p style="margin:0 0 24px;font-size:20px;line-height:1.3;font-weight:500;color:#04214e;">${escapeHtml(site.name)}</p>
${p(escapeHtml(t.greeting))}
${p(escapeHtml(t.received))}
${p(escapeHtml(t.next))}
${p(escapeHtml(t.reach).replace('{phone}', () => phoneLink))}
<p style="margin:24px 0 0;">${escapeHtml(t.signoff)}<br>${escapeHtml(site.name)}</p>
</div>
</body>
</html>
`
  return {
    to: oneLine(q.email),
    from: o.from,
    replyTo: o.replyTo,
    subject,
    html,
    text,
    // One key per claimed attempt: notifyQuote never sends this email again once it is sent.
    idempotencyKey: `quote-customer/${q.id}/${q.notifyAttempts}`,
  }
}
