# ADC Hauling website: design

Date: 2026-12-21
Status: approved by the client, 2026-12-21
Visual reference: `design/home-mockup.html` and `design/quote-mockup.html`, with Vietnamese versions `design/home-mockup-vi.html` and `design/quote-mockup-vi.html` (style B, shared styles in `design/mockup.css`). Tokens and type scale in `DESIGN.md`.

## Intent

ADC Hauling is a local small business that removes junk and debris. It serves two kinds of customer:

- Businesses: contractors, property managers and commercial sites. They need one-time or recurring hauling, sometimes at several sites.
- Homeowners and renters: one-time pickups of furniture, appliances, cleanouts, yard waste and remodel debris.

The owner prices each job from photos. The site exists to turn visitors into quote requests that carry those photos, so the owner can see the whole load and reply with an accurate price. Everything else on the site supports that.

## Goals

1. A visitor on a phone can send a quote request with photos in about two minutes.
2. The owner gets every request by email with the photos visible in the email, and can reply to the customer straight from it.
3. The site looks professional enough for business buyers while staying honest about being a local company.
4. Vietnamese-speaking customers can read the whole site and send a quote request in Vietnamese.

## Non-goals (v1)

- Online booking, payments or invoices
- Customer logins or accounts
- An owner dashboard for managing quotes (planned later; Supabase makes it a small addition)
- Blog, live chat, reviews widget (until real reviews exist), languages other than English and Vietnamese

## Anti-goals

- No claims the owner has not confirmed: licensing, insurance, response times, years in business, job counts.
- No AI-sounding wording and no template look. Pages must pass `gstack-design-lint --render` with zero blocks; any waiver names a reason about that page.
- A quote request must never be lost silently. If the email fails, the request is still saved and retried, and someone is alerted.

## Constraints

- Hosting: Vercel and Supabase only (client decision, 2026-12-21). No Fly.io.
- Vercel Functions reject request bodies over 4.5 MB by default, so photos must not pass through a Vercel function. The browser uploads them straight to Supabase Storage using signed upload URLs (each valid for 2 hours).
- Vercel Cron runs at most once a day on the Hobby plan and as often as once a minute on Pro. So a Supabase timer runs the retries. Vercel's Hobby plan is intended for personal projects, so a business site should expect Pro anyway. Terms and price to be confirmed before signup.
- Supabase pauses Free plan projects after about 7 days of low database activity, and a paused project breaks the quote form. Production needs Supabase Pro, or the client accepts that risk (open question).
- Sending email from the business requires the client's own domain with DNS records for the email provider.
- Small-business budget: keep monthly running costs low and the number of moving parts small.

## Approaches considered

### How quote photos are handled

| Option | What it is | Trade-off | Decision |
|---|---|---|---|
| A. Hosted form service | Static pages; a form service emails the request with photo links | Photo size and monthly upload allowances are too small (Netlify Forms: 8 MB per submission, 10 MB of uploads a month on its older free tier) | Rejected |
| B. Own small quote system | Photos to Supabase Storage, request saved in Postgres, email with thumbnails to the owner, confirmation to the customer | A few accounts to set up; needs a domain for email | **Chosen** |
| C. B plus a private quotes page | Owner logs in, sees every request, marks status, records the price | Login and more screens to maintain | Deferred to a later phase |

### Where the background work runs

| Option | Trade-off | Decision |
|---|---|---|
| 1. A Fly.io worker | Clean separation and easy retries, but a third service and bill | Rejected by the client |
| 2. Vercel and Supabase: emails sent right after the request is saved, with a Supabase timer as the safety net for retries and Vercel Cron for cleanup; thumbnails made in the browser | No extra service; retries depend on the Supabase timer reaching the site | **Chosen** |

### Where the quote form lives

The client asked for the form to be a pop-up or a separate page, not on the home page. **Chosen: a separate page at `/quote`.** A pop-up holding a two-step form with photo uploads is cramped on a phone. A page keeps the back button working, can be linked from a text message or a Google Business Profile, and is simpler to make accessible.

## Pages

The client asked to show only what is necessary. v1 has these pages and no others:

| Path | Purpose | Contents |
|---|---|---|
| `/` | Home | Header; hero with a truck photo under a navy tint, the headline, one sentence, and "Get a quote" and "Business accounts" buttons (no form); "For businesses" and "For homes" side by side, each a photo that runs to the screen edge (business to the left, homes to the right; full width on phones) and fades into the page at the bottom, with the heading 24px below it, then the list and link, and no box or colored fill; footer. Matches `design/home-mockup.html`. |
| `/quote` | Quote request | Title, one sentence, the two-step form, and a "Rather talk it through? Call..." line. Matches `design/quote-mockup.html`. Every "Get a quote" button goes here. `/quote?for=business` preselects "A business". |
| `/quote/sent` | Confirmation | What happens next and the phone number |
| `/business` | Business customers | What we haul for businesses, recurring and multi-site service, and the business account inquiry form |
| `/residential` | Home customers | What we take, what we don't take, and a "Get a quote" button |
| `/privacy` | Privacy notice | What we collect (photos, name, phone, email, location), why, and how long we keep it |
| 404 | Not found | Link home and to `/quote` |

Header: logo, Business, Residential, Contact (jumps to the footer), phone number, "Get a quote". On `/quote` the header is only the logo (links home) and the phone number, which stays visible on phones there, so the form has no menu to wander off through. Footer: phone, email, service area, link to privacy. No About page, service-area page or blog in v1.

### Languages

Every page exists in English and Vietnamese (client request, 2026-12-21).

- **URLs:** English at the root (`/`, `/quote`, `/business` and so on), Vietnamese under `/vi` (`/vi`, `/vi/quote`, `/vi/business`). Each page sets `<html lang>` and links its other-language twin with `hreflang` alternates, so search engines show the right one.
- **Switching:** a "Tiếng Việt" link in the header (on Vietnamese pages, "English") goes to the same page in the other language. No automatic redirect by browser language: a customer on a borrowed or English-set phone still gets the page they clicked.
- **Everything is translated:** page text, alt text, page titles and descriptions, form labels and error messages, `/quote/sent`, the privacy notice and the customer's confirmation email. The phone number, email address and "ADC Hauling" stay as they are.
- **Implementation:** Next.js App Router with a `[lang]` segment and one dictionary file per language (`en.json`, `vi.json`), following the Next.js internationalization guide. The exact routing setup is left to the builder.

## Copy rules

- Plain, specific sentences in the owner's voice. No sales language, no stock phrases, no em dashes.
- The mockup wording is the starting point. Home headline: "Junk and debris hauling, priced from photos."
- Anything not confirmed by the owner (phone, email, area, hours) is a visible placeholder in a single config file, never invented.
- **Vietnamese:** polite and plain, addressing the customer as "quý khách". It uses the everyday words customers use, such as "xà bần" (debris) and "lầu" (floor), which are common in Southern Vietnamese, the dialect most Vietnamese-American customers speak. The Vietnamese in the mockups is a draft: a native speaker, ideally the owner, reviews it before launch.

## Forms

### Quote form (`/quote`), two steps in one card

Step 1, "The job":

| Field | Rule |
|---|---|
| This is for | My home / A business. Default: My home |
| Photos | 1 to 10 images, at least 1 required |
| Describe the load | Required text, 500 characters max |
| ZIP code | Required, 5 digits |
| Preferred date | Optional, today or later |

Step 2, "Your details":

| Field | Rule |
|---|---|
| Name | Required |
| Phone | Required |
| Email | Optional; if given, the customer gets a confirmation email |
| Street address | Optional |
| Best way to reach you | Text, Call or Email. Default: Text. Email requires an email address |

"Continue" validates step 1 before showing step 2. "Back" returns to step 1 without losing anything. "Send request" stays disabled until every photo has finished uploading.

### Business account form (`/business`)

Company, contact name, phone, email (both required), number of sites and their addresses or ZIP codes, one-time or recurring, how often, what kind of material, optional photos (0 to 10), notes. It goes through the same pipeline with `kind = business_account`.

### Photo handling in the browser

- Resize each photo in the browser to at most 2000 px on the long edge and re-encode as JPEG at about 0.82 quality. Also make a 400 px thumbnail. Upload both. This cuts phone photos to a few hundred KB, strips location data, and means no server ever processes images.
- If the browser cannot decode a file (for example HEIC on desktop Chrome), upload the original if it is under 15 MB, with no thumbnail; the owner email links to it instead of showing it inline. Reject larger files with a clear message.
- Each photo shows as a thumbnail with upload progress and a remove button.

## Quote request flow

1. **Start.** When the first photo is added, the browser calls `POST /api/quotes`. The route checks a Cloudflare Turnstile token, a honeypot field and a per-IP rate limit (5 starts per hour, counted in Postgres). It creates a `quote_requests` row with status `uploading` and returns the quote id, a submit token (random, stored hashed, valid 2 hours), and signed upload URLs for the photo and thumbnail paths `quotes/{quote_id}/{n}.jpg` and `quotes/{quote_id}/{n}-thumb.jpg`. Adding more photos later asks the same route for more URLs, using the submit token.
2. **Upload.** The browser uploads each file straight to Supabase Storage with `uploadToSignedUrl`.
3. **Submit.** `POST /api/quotes/{id}/submit` with the submit token and the form fields. The route validates them (Zod), confirms the files exist, saves the fields, sets status `new`, and returns. The browser goes to `/quote/sent`.
4. **Notify.** In the same submit route, `after()` (Next.js) sends the emails once the response has gone out:
   - to the owner: all fields, the thumbnails inline, and a link to each full-size photo (signed URL valid 30 days). Reply-To is the customer's email when given.
   - to the customer, if they gave an email: a short confirmation, in the language they used on the site.
   - The owner email states the customer's language ("Language: Vietnamese"), so the owner knows how to reply.
   - On success the row becomes `notified`. On failure it stays `new` with the error recorded. `after()` is best-effort and never retried, so step 5 covers failures.
5. **Retry.** A timer in Supabase (pg_cron) calls `/api/cron/notify` every 5 minutes, with `CRON_SECRET` from Supabase Vault. It picks up rows that have been `new` for more than 2 minutes, retries the emails, and after 5 failed attempts sets status `failed`. If `HEARTBEAT_URL` is set, each run checks in with a heartbeat monitor (Healthchecks.io or similar) and reports any `failed` row. The monitor alerts the owner by its own email or SMS, so the alarm doesn't depend on ADC's email provider.
6. **Cleanup.** A daily Vercel Cron job deletes `uploading` rows older than 24 hours with their files, and deletes requests and photos older than 12 months.

The owner replies by phone, text or email. Pricing and scheduling stay outside the site in v1.

## Data

Supabase Postgres, with row-level security on and no public policies. Only server code (Vercel routes using the service key) reads or writes.

- `quote_requests`: id (uuid), created_at, locale (`en`, `vi`), kind (`home`, `business`, `business_account`), status (`uploading`, `new`, `notified`, `failed`), submit_token_hash, name, phone, email, contact_pref, zip, address, preferred_date, description, company, site_count, sites, frequency, notify_attempts, last_error, notified_at, ip_hash.
- `quote_photos`: id, quote_id, path, thumb_path, width, height, bytes, created_at.
- `rate_limits`: ip_hash, window_start, count.
- Storage bucket `quote-photos`, private.

## Photos

The client asked for images on the site. ADC has no photos of its own yet, so the home page uses three free Unsplash photos as placeholders:

| Where | Photo | Photographer |
|---|---|---|
| Home hero | White box truck parked by a building | Maxim Tolchinskiy |
| "For businesses" card | Room stripped down during a renovation | Stefan Lehner |
| "For homes" card | Old furniture piled up outside a garage | Tsai Derek |

- The Unsplash license allows free commercial use without credit, so the site shows none (client decision). The photographers are listed here for the record.
- In the build, the photos are saved into the repo and served through `next/image` (resized, WebP or AVIF), not hotlinked from Unsplash.
- Replace them with ADC's own photos as soon as possible. A stock truck in the hero could make a customer think it's ADC's truck, and photos of real jobs are more convincing than stock ones.

## Technology

- **Site and API:** Next.js (App Router) with TypeScript on Vercel. Plain CSS with the tokens from `DESIGN.md` as CSS variables; no UI library. Inter Tight self-hosted through `next/font` with the `latin` and `vietnamese` subsets.
- **Validation:** Zod schemas shared by the browser and the API routes.
- **Database and files:** Supabase (Postgres and Storage). Schema kept as SQL migrations in the repo; local development with the Supabase CLI.
- **Email:** Resend, sending from the client's domain (to be set up).
- **Spam:** Cloudflare Turnstile, honeypot field, per-IP rate limit.
- **Background work:** Next.js `after()` plus a Supabase timer (every 5 minutes for retries) and Vercel Cron (daily for cleanup).
- **Local SEO:** LocalBusiness structured data with name, phone and area served; page titles and descriptions; sitemap; Open Graph image. Link to the Google Business Profile if one exists.
- **Analytics:** Vercel Web Analytics (no cookie banner needed).

## Testing

- Unit tests for form validation and the browser photo resize.
- Integration tests for the API routes and the cron job against a local Supabase, with the email provider stubbed.
- One Playwright end-to-end test of `/quote` at phone size: add photos, both steps, submit, land on `/quote/sent`. The same test runs on `/vi/quote` and checks that the confirmation is in Vietnamese.
- A check that every key in `en.json` exists in `vi.json`, so no page shows a missing translation.
- `gstack-design-lint --render` on every page in both languages: zero blocks. Headers and buttons are checked at 320px wide in both languages, since Vietnamese runs longer.

## Decisions made without the client (overridable)

- **Two-step form in one card.** Keeps the form short on a phone. Photos start uploading in step 1, so they're done by the time the customer finishes step 2.
- **Second alarm besides email.** An optional heartbeat monitor alerts the owner if retries stop running or a request fails 5 times. `/quote/sent` shows the phone number, so customers can always call.
- **"Done" means two things.** First, the site runs locally against a local Supabase with every test passing. Second, it's deployed to accounts the client creates and owns, following a step-by-step runbook in the repo. The builder never holds the client's passwords.
- **Thumbnails and links.** Thumbnails are 400 px. Full-size photo links in the owner's email expire after 30 days, and the photos are kept for 12 months.
- **Logo placement.** The logo file is a JPEG on white, so it only appears on the paper header. A transparent PNG or SVG would let it go on navy too.

## Open questions for the client

1. Supabase plan: Pro (paid, never paused) or Free (the form stops working if Supabase pauses the project)? Needed before going live, not before building.
2. Domain and city: does the client own a domain for the business, and what city is it based in? The domain is needed to send email. The city sets the service-area copy and the Supabase region, which can't be changed later. Needed before going live.

## Content the owner must supply

Until these arrive, the site shows clear placeholders from one config file.

- Service area (city and nearby towns)
- Business phone number and the email address that should receive quote requests
- Domain name
- Items ADC does not take (for the residential page)
- Photos of the truck, crew and real jobs to replace the three placeholder photos (strongly recommended; a wide, landscape truck photo works best in the hero)
- A native Vietnamese speaker's review of the Vietnamese text (the owner, or someone the owner trusts)
- Optional: business hours, a transparent PNG or SVG of the logo

## Left to the builder

Component structure, file layout, exact validation and error messages (within the copy rules), loading states, email template layout (plain and readable, in the site colors), and the order of work.
