# ADC Hauling Website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build ADC Hauling's two-language marketing site and photo quote system (English and Vietnamese), which emails every request with its photos to the owner and never loses one silently.

**Architecture:**
- **Site:** Next.js 16 App Router on Vercel. Every page lives under `src/app/[lang]`. `src/proxy.ts` serves English at the root and Vietnamese under `/vi`.
- **Photos:** the browser resizes them and uploads straight to a private Supabase Storage bucket through signed upload URLs.
- **API routes:** these create the request, check the uploads, save the form, and send the emails after the response with `after()`.
- **Retries and cleanup:** two Vercel Cron routes. Notify runs every 5 minutes; cleanup runs daily.
- **Route handlers:** each is a thin wrapper around a plain function that takes its dependencies, so integration tests can call it with a real local Supabase and a fake email sender.

**Tech Stack:** Next.js 16.5, React 19, TypeScript, Zod 4, @supabase/supabase-js 2, Resend 6, Cloudflare Turnstile (plain script, no wrapper library), Vitest 5, Playwright 1.66, Vercel Web Analytics, Supabase CLI 2.100.

**Spec:** `docs/superpowers/specs/2026-12-21-adc-hauling-website-design.md`. Visual source: `design/home-mockup.html`, `design/quote-mockup.html`, `design/home-mockup-vi.html`, `design/quote-mockup-vi.html`, `design/mockup.css`, and the tokens and rules in `DESIGN.md`. Port markup, class names, CSS and copy from these files; do not redesign.

## Before you start

- **Docker:** Docker (Docker Desktop or OrbStack) must be running before Task 4. The Supabase CLI needs it for `supabase start`, and it isn't installed on this machine yet. Tasks 1 to 3 don't need it.
- **Machine:** Node 24 and npm are installed. The repo is not under git yet; Task 1 sets that up.
- **Design checker:** `~/.claude/skills/gstack/bin/gstack-design-lint`. It's a local tool, not a project dependency.
- **Accounts:** never create accounts or enter real keys. Local development uses the local Supabase, Turnstile's public test keys, and an outbox folder instead of Resend. The client creates the production accounts by following `docs/runbook.md` (Task 13).

## Global Constraints

- Hosting is Vercel and Supabase only.
- Photo bytes never pass through a Vercel function (Vercel rejects bodies over 4.5 MB). The browser uploads straight to Supabase Storage with signed upload URLs, each valid for 2 hours.
- Submit tokens are random, stored only as a SHA-256 hash, and valid for 2 hours from the start of the request.
- Rate limit: 5 request starts per IP per hour, counted in Postgres. IPs are stored only as a salted hash.
- Quote form: 1 to 10 photos. Business form: 0 to 10 photos.
- Photo processing:
  - The browser resizes each photo to at most 2000 px on the long edge, as JPEG at quality 0.82, and makes a 400 px thumbnail.
  - A file the browser can't decode is uploaded as the original if it is 15 MB or smaller, with no thumbnail. Larger files are rejected with a clear message.
- Field rules:
  - Describe the load: required, at most 500 characters.
  - ZIP: exactly 5 digits.
  - Preferred date: optional, today or later.
  - Name and phone: required. Email is optional, but required when the best way to reach the customer is Email.
- Email:
  - Owner email: all fields, thumbnails shown inline, a link to each full-size photo (signed URL valid 30 days), Reply-To set to the customer's email when given, and a line stating the customer's language.
  - Customer email: sent only if they gave an email, in the language they used on the site.
- Retries and cleanup:
  - The notify cron runs every 5 minutes. It retries rows that have been `new` for more than 2 minutes, and after 5 failed attempts sets status `failed`. Each run pings the heartbeat monitor.
  - The cleanup cron runs daily. It deletes `uploading` rows older than 24 hours with their files, and requests and photos older than 12 months.
- Data: row-level security is on with no public policies. Only server code with the secret key reads or writes. The storage bucket `quote-photos` is private.
- Copy:
  - No claims the owner has not confirmed: licensing, insurance, response times, years in business, job counts.
  - No em dashes, no sales language. Plain sentences in the owner's voice.
  - Vietnamese addresses the customer as "quý khách". Two-syllable words in headings and short hints are joined with U+00A0, the same as the `&nbsp;` in the mockups.
  - Anything the owner hasn't confirmed (phone, email, service area, items not taken) comes from `src/config/site.ts` and is visibly a placeholder.
- Styling:
  - Plain CSS with the `DESIGN.md` tokens as CSS variables; no UI library and no Tailwind.
  - Font: Inter Tight via `next/font/google`, subsets `latin` and `vietnamese`, weights 200, 400 and 500 only.
  - Type scale: 14, 16, 18, 20, 28, 40, 52, 76. Every button, input and choice is at least 48 px tall.
- Design checks: every page in both languages passes `gstack-design-lint --render` with zero blocks and at most 3 waivers per page. No page scrolls sideways at 320 px wide.
- Next.js 16 conventions: the request file is `proxy.ts`, not `middleware.ts`. `params` and `searchParams` are Promises. Use the `PageProps`, `LayoutProps` and `RouteContext` helper types.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A photo upload fails on a weak phone connection.** That photo shows as failed with a Retry button, "Send request" stays disabled, Retry uploads it, and nothing else is lost. Test: Task 11, `upload failure can be retried`.
2. **Double-tapping "Send request", or the browser resending the submit.** The second submit returns success without sending a second email. Test: Task 8, `second submit with same token is a no-op`.
3. **Preferred date near midnight.** In California at 9 pm, the UTC date is already tomorrow, so a check against the server's date would reject "today". The server must accept any date from yesterday (UTC) onward; the browser's date picker sets `min` to the local today. Test: Task 5, `accepts today in a timezone behind UTC`.
4. **Phone and ZIP as people type them.** Phones: "(555) 555-0100", "555.555.0100", "+1 555 555 0100". ZIPs with a leading zero, like "02134", must stay strings. Test: Task 5, `phone formats` and `zip keeps leading zero`.
5. **A tab left open past 2 hours, then submitted.** The form shows a plain message, with the phone number, to add the photos again or call. It does not show a generic error. Test: Task 8, `expired token returns 410`, and Task 11, which renders that message.

---

## File structure

```
src/
  proxy.ts                         locale routing
  config/site.ts                   every owner-supplied value and placeholder
  i18n/locales.ts                  Locale type, hasLocale, localePath, stripLocale
  i18n/dictionaries/en.json, vi.json
  i18n/get-dictionary.ts           getDictionary(locale), Dictionary type
  lib/seo.ts                       pageMetadata, localBusinessJsonLd
  lib/validation/quote.ts          Zod schemas shared by browser and server
  lib/photos/types.ts              PHOTO_EXTS, PhotoExt (shared by server and browser)
  lib/photos/plan.ts               pure photo rules (sizes, ext, fallback)
  lib/photos/prepare.ts            browser resize and thumbnail
  lib/photos/upload.ts             browser upload to a signed URL
  lib/supabase-browser.ts          browser client (publishable key)
  lib/server/env.ts                typed env access
  lib/server/supabase.ts           service client (secret key), server-only
  lib/server/crypto.ts             tokens, hashes, client IP
  lib/server/turnstile.ts          siteverify call
  lib/server/quotes-repo.ts        every database call
  lib/server/photo-storage.ts      every storage call
  lib/server/deps.ts               Deps type and getDeps()
  lib/server/email/types.ts, escape.ts, owner-email.ts, customer-email.ts,
                   resend-sender.ts, outbox-sender.ts, index.ts
  lib/server/notify.ts             notifyQuote
  lib/server/handlers/start-quote.ts, submit-quote.ts, cron.ts
  app/sitemap.ts, robots.ts
  app/api/quotes/route.ts                    POST start / more
  app/api/quotes/[id]/submit/route.ts        POST submit
  app/api/cron/notify/route.ts, cleanup/route.ts   GET
  app/[lang]/layout.tsx, page.tsx, not-found.tsx, [...rest]/page.tsx,
            quote/page.tsx, quote/sent/page.tsx, business/page.tsx,
            residential/page.tsx, privacy/page.tsx
  components/Header.tsx, Footer.tsx, LangLink.tsx, Turnstile.tsx
  components/quote/QuoteForm.tsx, PhotoPicker.tsx, usePhotoUploads.ts, FieldError.tsx
  components/business/BusinessForm.tsx
  styles/globals.css                port of design/mockup.css + page styles
public/images/  logo.webp, logo.png, hero-truck.jpg, renovation.jpg, furniture.jpg
public/og.jpg
supabase/config.toml, supabase/migrations/20261221000000_init.sql
tests/unit/, tests/integration/, tests/e2e/, tests/helpers/
scripts/with-local-env.mjs, scripts/lint-pages.mjs
design/lint-waivers.json
vercel.json, .env.example, docs/runbook.md, README.md
```

---

### Task 1: Project scaffold, locales and locale routing

**Files:**
- Create: the Next.js scaffold in the repo root, plus `vitest.config.ts`, `.env.example`, `src/i18n/locales.ts`, `src/i18n/dictionaries/en.json`, `src/i18n/dictionaries/vi.json`, `src/i18n/get-dictionary.ts`, `src/proxy.ts`
- Test: `tests/unit/locales.test.ts`, `tests/unit/dictionaries.test.ts`, `tests/unit/proxy.test.ts`

**Interfaces:**
- Produces:
  - `locales = ['en','vi'] as const`, `type Locale`, `defaultLocale: Locale = 'en'`
  - `hasLocale(v: string): v is Locale`
  - `localePath(locale: Locale, path: string): string`
  - `stripLocale(pathname: string): { locale: Locale; path: string }`
  - `getDictionary(locale: Locale): Promise<Dictionary>`, where `type Dictionary = typeof import('./dictionaries/en.json')`
  - `proxy(request: NextRequest): NextResponse`

- [ ] **Step 1: Initialize git and scaffold**

Run `git init -b main` in `/Users/ptan24b58/Desktop/adchauling`.

Scaffold with `npx create-next-app@16` into a scratch folder outside the repo, with these options: TypeScript, App Router, `src/` directory, ESLint, no Tailwind, import alias `@/*`, npm. Then move its files into the repo root. Don't let it overwrite `DESIGN.md`, `design/` or `docs/`. Delete the starter `src/app/page.tsx`, `layout.tsx` and the CSS module.

Install the dependencies:
- Runtime: `zod @supabase/supabase-js resend @vercel/analytics server-only`
- Dev: `vitest @playwright/test`

Add to `.gitignore`: `.env*.local`, `.outbox/`, `.lint/`, `test-results/`, `playwright-report/`, `tests/fixtures/.generated/`, `.gstack/`, `supabase/.temp/`.

Add these npm scripts:
- `"test": "vitest run --dir tests/unit"`
- `"test:int": "node scripts/with-local-env.mjs vitest run --dir tests/integration --no-file-parallelism"`
- `"test:e2e": "node scripts/with-local-env.mjs playwright test"`
- `"lint:design": "node scripts/lint-pages.mjs"`

(The two scripts they call arrive in Tasks 2 and 4.)

Write `.env.example` with every variable from Task 4 Step 6, with its local default.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/unit/locales.test.ts
import { localePath, stripLocale, hasLocale } from '@/i18n/locales'
test('localePath', () => {
  expect(localePath('en', '/')).toBe('/')
  expect(localePath('en', '/quote')).toBe('/quote')
  expect(localePath('vi', '/')).toBe('/vi')
  expect(localePath('vi', '/quote/sent')).toBe('/vi/quote/sent')
})
test('stripLocale', () => {
  expect(stripLocale('/vi/quote')).toEqual({ locale: 'vi', path: '/quote' })
  expect(stripLocale('/vi')).toEqual({ locale: 'vi', path: '/' })
  expect(stripLocale('/quote')).toEqual({ locale: 'en', path: '/quote' })
  expect(stripLocale('/video')).toEqual({ locale: 'en', path: '/video' })
})
test('hasLocale', () => { expect(hasLocale('vi')).toBe(true); expect(hasLocale('fr')).toBe(false) })

// tests/unit/dictionaries.test.ts: every key path in en.json exists in vi.json and vice versa,
// every leaf is a non-empty string, and no value in either file contains "—" or "–".
test('en and vi have the same keys', () => { expect(keyPaths(vi)).toEqual(keyPaths(en)) })
test('no empty strings and no dashes', () => { /* walk leaves of both */ })

// tests/unit/proxy.test.ts
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
const run = (p: string) => proxy(new NextRequest(`http://localhost${p}`))
test('english root is rewritten to /en', () => {
  expect(run('/quote').headers.get('x-middleware-rewrite')).toBe('http://localhost/en/quote')
  expect(run('/').headers.get('x-middleware-rewrite')).toBe('http://localhost/en')
})
test('/en prefix redirects to the unprefixed url', () => {
  const r = run('/en/quote?for=business'); expect(r.status).toBe(308)
  expect(r.headers.get('location')).toBe('http://localhost/quote?for=business')
})
test('/vi passes through', () => { expect(run('/vi/quote').headers.get('x-middleware-rewrite')).toBeNull() })
test('browser language never redirects', () => {
  const r = proxy(new NextRequest('http://localhost/quote', { headers: { 'accept-language': 'vi-VN,vi;q=0.9' } }))
  expect(r.headers.get('x-middleware-rewrite')).toBe('http://localhost/en/quote'); expect(r.headers.get('location')).toBeNull()
})
```

`vitest.config.ts`: `resolve.alias` maps `@` to `./src`, `test.globals: true`, environment `node`. Alias `server-only` to an empty module in tests.

- [ ] **Step 3: Run `npm test`**. Expected: FAIL, modules not found.

- [ ] **Step 4: Implement**

Write `locales.ts`, `get-dictionary.ts` (`import 'server-only'`, dynamic `import()` of the JSON) and `proxy.ts`:
- Rewrite non-`/vi` paths to `/en` + path.
- Redirect `/en` and `/en/...` with 308.
- `next()` for `/vi`.
- `config.matcher`: `'/((?!api|_next/static|_next/image|images|og.jpg|favicon.ico|sitemap.xml|robots.txt).*)'`

Seed `en.json` and `vi.json` with a `meta` group: `siteName`, plus `home.title` and `home.description`. Later tasks add groups.

- [ ] **Step 5: Run `npm test`**. Expected: PASS.

- [ ] **Step 6: Commit** with message `scaffold Next.js app with locale routing`.

---

### Task 2: Site shell: styles, header, footer, layout, SEO, 404

**Files:**
- Create:
  - `src/config/site.ts`, `src/styles/globals.css`, `src/lib/seo.ts`
  - `src/components/Header.tsx`, `src/components/Footer.tsx`, `src/components/LangLink.tsx`
  - `src/app/[lang]/layout.tsx`, `src/app/[lang]/not-found.tsx`, `src/app/[lang]/[...rest]/page.tsx`
  - `src/app/sitemap.ts`, `src/app/robots.ts`
  - `playwright.config.ts`, `tests/e2e/global-setup.ts` (no-op for now)
  - `scripts/with-local-env.mjs` (env passthrough only for now; Task 4 adds Supabase)
  - `public/images/logo.webp`, `public/images/logo.png` (copied from `design/assets/`)
- Test: `tests/unit/seo.test.ts`, `tests/e2e/shell.spec.ts`

**Interfaces:**
- Consumes: `localePath`, `stripLocale`, `getDictionary` (Task 1)
- Produces:
  - `site` (see Step 3)
  - `pageMetadata(locale: Locale, path: string, text: { title: string; description: string }): Metadata`
  - `localBusinessJsonLd(): Record<string, unknown>`
  - `<Header locale dict variant: 'full' | 'form' />`, where `form` shows only the logo, the language link and the phone
  - `<Footer locale dict />`
  - `<LangLink locale path />`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/seo.test.ts
test('pageMetadata alternates', () => {
  const m = pageMetadata('vi', '/quote', { title: 'T', description: 'D' })
  expect(m.alternates?.canonical).toBe('/vi/quote')
  expect(m.alternates?.languages).toEqual({ en: '/quote', vi: '/vi/quote', 'x-default': '/quote' })
  expect(m.openGraph?.locale).toBe('vi_VN')
})
test('localBusinessJsonLd uses config values only', () => {
  const j = localBusinessJsonLd()
  expect(j['@type']).toBe('LocalBusiness'); expect(j.telephone).toBe(site.phone.tel)
  expect(JSON.stringify(j)).not.toMatch(/licens|insur|years/i)
})

// tests/e2e/shell.spec.ts (Chromium, desktop and the Pixel 7 project)
for (const [path, lang, twin] of [['/', 'en', '/vi'], ['/vi', 'vi', '/']] as const) {
  test(`shell ${path}`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator(`link[rel=alternate][hreflang=${lang === 'en' ? 'vi' : 'en'}]`)).toHaveCount(1)
    await expect(page.getByRole('link', { name: lang === 'en' ? 'Tiếng Việt' : 'English' })).toHaveAttribute('href', twin)
  })
}
test('unknown urls are 404 in both languages', async ({ request, page }) => {
  expect((await request.get('/nope')).status()).toBe(404)
  expect((await request.get('/vi/nope')).status()).toBe(404)
  await page.goto('/vi/nope'); await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
})
```

`playwright.config.ts`:
- `webServer`: `npm run build && npm run start -- -p 3100`, `url: 'http://localhost:3100'`.
- Projects: `desktop` (1440x900) and `phone` (`devices['Pixel 7']`).
- `globalSetup: './tests/e2e/global-setup.ts'`. Create it now as a no-op; Task 11 fills it in.

- [ ] **Step 2: Run `npm test` and `npm run test:e2e -- shell`**. Expected: FAIL.

- [ ] **Step 3: Implement**

**`site.ts`**
- `name: 'ADC Hauling'`
- `phone: { display: '(555) 555-0100', tel: '+15555550100' }`
- `email: 'quotes@example.com'`
- `serviceArea: { en: string; vi: string }`
- `doNotTake: { en: string[]; vi: string[] } | null`
- `googleBusinessProfileUrl: string | null`

Mark every placeholder with a `// PLACEHOLDER: owner to supply` comment.

**`globals.css`**
- Port `design/mockup.css` whole: tokens, type scale, Vietnamese `html:lang(vi)` rules, header, footer, buttons, form and photo-tile styles.
- Add the page-specific rules from the `<style>` blocks of the four mockups.
- `--sans` comes from the `next/font` variable.

**Layout** (`src/app/[lang]/layout.tsx`)
- `generateStaticParams` returns both locales, and `dynamicParams = false`.
- `<html lang>`, the Inter Tight font class, and `<Analytics />` from `@vercel/analytics/next`.
- The LocalBusiness JSON-LD as a `<script type="application/ld+json">`.
- `metadataBase` from `NEXT_PUBLIC_SITE_URL`.

**Header and footer**
- Port the header and footer markup from `design/home-mockup.html` and `design/home-mockup-vi.html` exactly, with the same classes, skip link and `aria-label`s.
- The language link uses `hreflang` and `lang` attributes.
- `Contact` jumps to `#contact` on the footer.
- The footer holds the phone, the email, `site.serviceArea` in the page's language, a link to `/privacy`, and a link to `site.googleBusinessProfileUrl` when it isn't null.

**`sitemap.ts`**
- One entry for each of the 6 paths in each language: `/`, `/quote`, `/quote/sent`, `/business`, `/residential`, `/privacy`.
- Each entry has `alternates.languages`.

**`robots.ts`**
- Allow all, disallow `/api/`, and point to the sitemap.

**404**
- `[...rest]/page.tsx` calls `notFound()`.
- `not-found.tsx` is a client component. It reads `usePathname()`, picks the language with `stripLocale`, and shows that language's `notFound` text (import only the two `notFound` groups) with links to home and the quote page.
- Add the dictionary groups `header`, `footer` and `notFound` in both languages.

- [ ] **Step 4: Run both test commands**. Expected: PASS.

- [ ] **Step 5: Commit** with message `add site shell, SEO metadata and 404`.

---

### Task 3: Content pages, photos and the design check

**Files:**
- Create:
  - `src/app/[lang]/page.tsx`, `residential/page.tsx`, `privacy/page.tsx`, `quote/sent/page.tsx`
  - `business/page.tsx` (page content plus a `<div id="business-form" />` slot that Task 12 fills)
  - `public/images/*.jpg`, `public/og.jpg`
  - `scripts/lint-pages.mjs`, `design/lint-waivers.json`
- Modify: both dictionaries
- Test: `tests/e2e/pages.spec.ts`

**Interfaces:**
- Consumes: `Header`, `Footer`, `pageMetadata`, `site`, `getDictionary`
- Produces: the dictionary groups `home`, `residential`, `business`, `privacy` and `sent`.

- [ ] **Step 1: Ask the user before downloading photos.** Ask them in chat to approve downloading these three Unsplash photos into `public/images/`:
- `hero-truck.jpg`: `https://images.unsplash.com/photo-1601467995997-ac1ae9a8fff4?w=2000&q=80&fm=jpg`
- `renovation.jpg`: `photo-1634586648651-f1fb9ec10d90`, same parameters but `w=1600`
- `furniture.jpg`: `photo-1722927621756-6030e4191867`, same parameters but `w=1600`

Each is roughly 0.2 to 0.6 MB. Wait for a yes.

Then make `public/og.jpg`, a 1200x630 crop of the hero photo, with `sips`. If the user says no, keep the pages working with a navy fill in place of each photo and say so in the task report.

- [ ] **Step 2: Write the failing test**

```ts
// tests/e2e/pages.spec.ts
const paths = ['/', '/quote/sent', '/business', '/residential', '/privacy']
for (const base of paths) for (const lang of ['en', 'vi'] as const) {
  const url = lang === 'vi' ? (base === '/' ? '/vi' : `/vi${base}`) : base
  test(`${url} renders, has one h1, no sideways scroll at 320`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    const res = await page.goto(url); expect(res!.status()).toBe(200)
    await expect(page.locator('h1')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('body').innerText()).not.toMatch(/licensed|insured|[—–]/i)
  })
}
test('home photos reach the screen edges', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto('/')
  const boxes = await page.locator('.door img').evaluateAll(els => els.map(e => e.getBoundingClientRect()))
  expect(Math.round(boxes[0].left)).toBe(0); expect(Math.round(boxes[1].right)).toBe(1440)
})
test('every Get a quote link goes to the quote page', async ({ page }) => {
  await page.goto('/vi'); for (const a of await page.getByRole('link', { name: /Nhận báo giá/ }).all())
    expect(await a.getAttribute('href')).toBe('/vi/quote')
})
```

- [ ] **Step 3: Run `npm run test:e2e -- pages`**. Expected: FAIL.

- [ ] **Step 4: Implement the pages**

**Home**
- Port `design/home-mockup.html` and `home-mockup-vi.html`, with all copy moved into the dictionaries.
- The hero photo is a `next/image` with `fill priority sizes="100vw"`, under a gradient div that keeps the mockup's tint.
- The two column photos are `next/image` at `width={1200} height={800} sizes="(max-width: 980px) 100vw, 50vw"`, with the edge-bleed and bottom-fade CSS from the mockup.
- "Business accounts" links to `/business`. The business column link also goes to `/business`. The homes column link goes to `/quote`.

**New pages**
Write their copy under the copy rules, English first, then Vietnamese in the same register as the mockups.
- **`/residential`:** what we take (the home list from the mockup, expanded to short lines), what we don't take (`site.doNotTake`, or a visible placeholder line when it is null), how quoting works (send photos, we reply with a price by your chosen contact method), and a "Get a quote" button.
- **`/business`:** what we haul for businesses, recurring pickups, several sites under one account, and the form slot with the heading "Open a business account".
- **`/privacy`:**
  - What we collect: photos, name, phone, email, ZIP and street address.
  - Why: to price the job and contact you.
  - How long we keep it: 12 months, and unfinished uploads 24 hours.
  - Who stores it: Supabase, Vercel, Resend, Cloudflare Turnstile, and Vercel Analytics with no cookies.
  - How to ask for deletion: phone or email from `site`.
- **`/quote/sent`:**
  - The heading "We have your request" ("Chúng tôi đã nhận yêu cầu").
  - What happens next: we look at the photos and reply with a price by your chosen contact method. Make no time promise.
  - The phone number.
  - Use `robots: { index: false }`.
- **Header variant:** use the `form` variant on `/quote` and `/business` (logo, language link, phone). Use `full` everywhere else.
- **Metadata:** every page exports `generateMetadata` through `pageMetadata`.

- [ ] **Step 5: Write the design check script**

`scripts/lint-pages.mjs`:
- Expects the app running on `http://localhost:3100`.
- Lints every page that is a key in `design/lint-waivers.json`. Seed the keys `/`, `/quote/sent`, `/business`, `/residential`, `/privacy` and `/nope`, each also under `/vi`. Task 11 adds `/quote` and `/vi/quote`.
- Rewrites root-relative `href`/`src` attributes to absolute URLs.
- Inserts each page's waivers from `design/lint-waivers.json` (`{ "<url path>": ["rule: reason", ...] }`) as `<!-- gstack-lint-disable rule: reason -->` right after `<body>`.
- Writes the result to `.lint/<slug>.html`.
- Runs `~/.claude/skills/gstack/bin/gstack-design-lint .lint --job hire --render`, plus a static pass `gstack-design-lint src --job hire`.
- Exits 1 on any block or ask.

Seed `design/lint-waivers.json` with the home page's remaining waivers from the mockups, `dead-band` and `screen-word-budget`. Other pages start with an empty list. Use the same reasons, rewritten to share a word with the page. Vietnamese reasons use ASCII words such as "ADC Hauling", "garage", "ZIP" or "Email", because the checker splits words at accented letters.

- [ ] **Step 6: Run the checks.** Run `npm run test:e2e -- pages` (expected: PASS). Then start the app (`npm run build && npm run start -- -p 3100`) and run `npm run lint:design` (expected: `blocks=0 ask=0`, at most 3 waivers per page).

- [ ] **Step 7: Commit** with message `add content pages, photos and design check`.

---

### Task 4: Database schema, repository and storage

**Files:**
- Create:
  - `supabase/config.toml` (run `supabase init`)
  - `supabase/migrations/20261221000000_init.sql`
  - `src/lib/server/env.ts`, `src/lib/server/supabase.ts`, `src/lib/server/crypto.ts`
  - `src/lib/server/quotes-repo.ts`, `src/lib/server/photo-storage.ts`
  - `src/lib/photos/types.ts`: `export const PHOTO_EXTS = ['jpg','png','webp','heic','heif','gif'] as const; export type PhotoExt = typeof PHOTO_EXTS[number]`
  - Rewrite `scripts/with-local-env.mjs`
- Test: `tests/integration/repo.test.ts`, `tests/unit/crypto.test.ts`, `tests/helpers/db.ts`

**Interfaces:**
- Produces:
  - `createServiceClient(): SupabaseClient`
  - From `crypto.ts`:
    - `newSubmitToken(): { token: string; hash: string }`
    - `hashToken(t: string): string`
    - `hashIp(ip: string, salt: string): string`
    - `clientIp(h: Headers): string`
  - Types:
    - `QuoteRow`, the camelCase row type covering every column in Step 3
    - `QuoteKind = 'home' | 'business' | 'business_account'`
    - `QuoteStatus = 'uploading' | 'new' | 'notified' | 'failed'`
  - From `quotes-repo.ts`, each taking `db: SupabaseClient` first:
    - `createQuote(db, { locale, kind, tokenHash, ipHash }): Promise<{ id: string }>`
    - `reservePhotoSlots(db, id, count): Promise<number[]>`, which throws `SlotLimitError` past 30
    - `getQuote(db, id): Promise<QuoteRow | null>`
    - `submitQuote(db, id, columns: SubmitColumns, photos: PhotoRecord[], now: Date): Promise<boolean>`, which returns false if the row was not `uploading`
    - `claimForNotify(db, id): Promise<(QuoteRow & { photos: PhotoRecord[] }) | null>`
    - `markNotified(db, id, now)`
    - `recordNotifyFailure(db, id, error: string): Promise<QuoteStatus>`
    - `listDueForNotify(db, submittedBefore: Date): Promise<string[]>`
    - `listQuotesToDelete(db, now): Promise<string[]>`
    - `deleteQuotes(db, ids)`
    - `deleteOldRateLimits(db, now)`
    - `hitRateLimit(db, ipHash, now): Promise<boolean>`, which returns false when over the limit
  - From `photo-storage.ts`:
    - `BUCKET = 'quote-photos'`
    - `photoPath(id, n, ext)`, which returns `quotes/${id}/${n}.${ext}`
    - `thumbPath(id, n)`, which returns `quotes/${id}/${n}-thumb.jpg`
    - `createUploadTargets(db, id, slots: { n: number; ext: PhotoExt; thumb: boolean }[]): Promise<UploadTarget[]>`
    - `listUploaded(db, id): Promise<Set<string>>`, a set of object names
    - `signedUrl(db, path, seconds): Promise<string>`
    - `removePaths(db, paths)`
    - `deleteQuoteFolder(db, id)`
  - `type UploadTarget = { n: number; path: string; token: string; thumbPath: string | null; thumbToken: string | null }`
  - `type PhotoRecord = { n: number; path: string; thumbPath: string | null; width: number | null; height: number | null; bytes: number }`
  - `type SubmitColumns = Partial<Pick<QuoteRow, 'kind' | 'name' | 'phone' | 'email' | 'contactPref' | 'zip' | 'address' | 'preferredDate' | 'description' | 'company' | 'siteCount' | 'sites' | 'frequency' | 'notes'>>`

- [ ] **Step 1: Write the migration**

**`quote_requests`**
- Columns:
  - `id uuid pk default gen_random_uuid()`
  - `created_at timestamptz default now()`
  - `submitted_at timestamptz`
  - `locale text check in ('en','vi')`
  - `kind text check in ('home','business','business_account')`
  - `status text default 'uploading' check in ('uploading','new','notified','failed')`
  - `submit_token_hash text not null`
  - `photo_slots int default 0`
  - Contact: `name`, `phone`, `email`, `contact_pref check in ('text','call','email')`
  - Job: `zip`, `address`, `preferred_date date`, `description`
  - Business: `company`, `site_count int`, `sites`, `frequency`, `notes`
  - Notification: `notify_attempts int default 0`, `last_error`, `notified_at`
  - `ip_hash text`
- Indexes on `(status, submitted_at)` and `created_at`.

**`quote_photos`**
- Columns: `id`, `quote_id uuid references quote_requests on delete cascade`, `n int`, `path text`, `thumb_path text`, `width int`, `height int`, `bytes int`, `created_at`.
- `unique(quote_id, n)`.

**`rate_limits`**
- Columns: `ip_hash`, `window_start timestamptz`, `count int`.
- Primary key `(ip_hash, window_start)`.

**Security and storage**
- Enable RLS on all three tables, with no policies.
- Create the bucket:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quote-photos','quote-photos', false, 15728640, array['image/*']);
```

**Functions** (`security definer`, with execute revoked from `anon` and `authenticated`):
- `rate_limit_hit(p_ip_hash text, p_now timestamptz, p_max int) returns boolean`: upsert into the hour window `date_trunc('hour', p_now)`, then return `count <= p_max`.
- `reserve_photo_slots(p_id uuid, p_count int) returns int[]`: atomically raise `photo_slots`, raise an exception past 30, and return the new indexes.
- `submit_quote(p_id uuid, p_columns jsonb, p_photos jsonb, p_now timestamptz) returns boolean`. In one statement block:
  - Update the row where `status = 'uploading'`: set the columns, `status = 'new'` and `submitted_at = p_now`.
  - Insert the photos.
  - Return whether the row was updated.

(30 slots allow for photos removed and added again. The submit still caps at 10 photos. Both `photo_slots`, `submitted_at` and `notes` are builder calls the spec left open: `submitted_at` keeps the cron job from racing `after()`, and `notes` holds the business form's notes field.)

- [ ] **Step 2: Write the failing tests**

```ts
// tests/unit/crypto.test.ts
test('token hash round trip', () => { const { token, hash } = newSubmitToken(); expect(hashToken(token)).toBe(hash); expect(token.length).toBeGreaterThanOrEqual(43) })
test('clientIp takes the first forwarded address', () => {
  expect(clientIp(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }))).toBe('203.0.113.9')
  expect(clientIp(new Headers())).toBe('unknown')
})

// tests/integration/repo.test.ts (local Supabase; reset tables in beforeEach via tests/helpers/db.ts)
test('rate limit allows 5 per hour then blocks', async () => {
  const now = new Date('2026-12-21T10:05:00Z')
  for (let i = 0; i < 5; i++) expect(await hitRateLimit(db, 'ip1', now)).toBe(true)
  expect(await hitRateLimit(db, 'ip1', now)).toBe(false)
  expect(await hitRateLimit(db, 'ip1', new Date('2026-12-21T11:00:00Z'))).toBe(true)
})
test('photo slots are sequential and capped at 30', async () => {
  const { id } = await createQuote(db, base); expect(await reservePhotoSlots(db, id, 3)).toEqual([0, 1, 2])
  expect(await reservePhotoSlots(db, id, 2)).toEqual([3, 4]); await expect(reservePhotoSlots(db, id, 26)).rejects.toThrow()
})
test('submitQuote only succeeds once', async () => {
  const { id } = await createQuote(db, base)
  expect(await submitQuote(db, id, columns, [photo0], now)).toBe(true)
  expect(await submitQuote(db, id, columns, [photo0], now)).toBe(false)
  expect((await getQuote(db, id))!.status).toBe('new')
})
test('recordNotifyFailure fails the row on the 5th attempt', async () => { /* claim+fail 5x; statuses new,new,new,new,failed */ })
test('signed upload target accepts an upload and listUploaded sees it', async () => { /* createUploadTargets → uploadToSignedUrl with a 1x1 jpeg → listUploaded has '0.jpg' and '0-thumb.jpg' */ })
test('anon key cannot read quote_requests or the bucket', async () => { /* publishable-key client select returns [] / error; storage download errors */ })
```

`scripts/with-local-env.mjs`:
- Runs `supabase status -o json`.
- Maps the output to `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`. The CLI's key names differ by version: use `PUBLISHABLE_KEY`/`SECRET_KEY` when present, otherwise `ANON_KEY`/`SERVICE_ROLE_KEY`.
- Sets the test defaults from Step 6 for anything unset.
- Spawns the rest of its arguments with that environment.

- [ ] **Step 3: Run the tests.** Run `supabase start && supabase db reset`, then `npm test` and `npm run test:int`. Expected: FAIL, modules not found.

- [ ] **Step 4: Implement** `env.ts` (reads and checks the env), `supabase.ts`, `crypto.ts` (Node `crypto`: 32 random bytes as base64url, SHA-256 hex), `quotes-repo.ts` (calls the SQL functions through `db.rpc`), and `photo-storage.ts`.

- [ ] **Step 5: Run the tests again.** Expected: PASS.

- [ ] **Step 6: Record the environment variables** in `.env.example`, each with a one-line comment:
- `NEXT_PUBLIC_SITE_URL=http://localhost:3100`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA`
- `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`
- `EMAIL_TRANSPORT=outbox` (`outbox` or `resend`)
- `RESEND_API_KEY=`
- `EMAIL_FROM="ADC Hauling <quotes@example.com>"`
- `OWNER_EMAIL=owner@example.com`
- `CRON_SECRET=local-cron-secret`
- `HEARTBEAT_URL=`
- `IP_HASH_SALT=local-salt`

- [ ] **Step 7: Commit** with message `add database schema, repository and photo storage`.

---

### Task 5: Shared form validation

**Files:**
- Create: `src/lib/validation/quote.ts`
- Test: `tests/unit/validation.test.ts`

**Interfaces:**
- Produces:
  - `type MessageKey`, one of:
    - `'required'`, `'zip'`, `'phone'`, `'email'`, `'emailNeeded'`
    - `'tooLong'`, `'date'`, `'photosMin'`, `'photosMax'`, `'siteCount'`
  - Schemas: `jobSchema`, `detailsSchema`, `quoteFieldsSchema`, `businessAccountSchema`, `photoRequestSchema`, `photoManifestSchema`, `startRequestSchema`, `submitRequestSchema`
  - Inferred types: `QuoteFields`, `BusinessAccountFields`, `PhotoManifestEntry = { n: number; ext: PhotoExt; thumb: boolean; width: number | null; height: number | null; bytes: number }`
  - `issuesToFieldErrors(error: z.ZodError): Record<string, MessageKey>`
  - The browser turns a message key into words with the dictionary group `formErrors`.

- [ ] **Step 1: Write the failing tests**

```ts
const now = new Date('2026-12-22T04:30:00Z')   // 8:30 pm Dec 21 in California
test('accepts today in a timezone behind UTC', () => {
  expect(parseJob({ ...job, preferredDate: '2026-12-21' }, now).success).toBe(true)
})
test('rejects a date two days back', () => { expect(parseJob({ ...job, preferredDate: '2026-12-20' }, now).success).toBe(false) })
test('phone formats', () => {
  for (const p of ['(555) 555-0100', '555.555.0100', '+1 555 555 0100', '5555550100'])
    expect(parseDetails({ ...details, phone: p }).data?.phone).toBe('+15555550100')
  expect(parseDetails({ ...details, phone: '555-0100' }).success).toBe(false)
})
test('zip keeps leading zero', () => { expect(parseJob({ ...job, zip: '02134' }, now).data?.zip).toBe('02134'); expect(parseJob({ ...job, zip: '2134' }, now).success).toBe(false) })
test('description counts characters, NFC', () => {
  const nfd = 'ệ'.normalize('NFD').repeat(500)        // 1000 code units before NFC
  expect(parseJob({ ...job, description: nfd }, now).success).toBe(true)
  expect(parseJob({ ...job, description: 'a'.repeat(501) }, now).error?.issues[0].message).toBe('tooLong')
})
test('email required when contact pref is email', () => {
  const r = parseDetails({ ...details, contactPref: 'email', email: '' })
  expect(issuesToFieldErrors(r.error!)).toEqual({ email: 'emailNeeded' })
})
test('honeypot must be empty and photos within limits', () => { /* startRequestSchema: website 'x' fails; quote manifest [] fails photosMin; 11 fails photosMax; business_account [] passes */ })
```

Date rule: the schema factory `makeJobSchema(now: () => Date)` sets the floor to `yesterday = UTC date of now minus 1 day`. `jobSchema` is `makeJobSchema(() => new Date())`. The helpers `parseJob` and `parseDetails` in the test file wrap them.

- [ ] **Step 2: Run `npm test -- validation`**. Expected: FAIL.

- [ ] **Step 3: Implement**

Text fields: trim them and normalize to NFC before checking length, and count length in code points (`[...s].length`).

Limits:
- name ≤ 100; address ≤ 200; company ≤ 120
- `siteCount` an integer from 1 to 50
- `sites` ≤ 1000; `material` ≤ 300; `notes` ≤ 1000

Enum values:
- `frequency`: `'one_time' | 'weekly' | 'every_two_weeks' | 'monthly' | 'as_needed'`
- `ext`: `z.enum(PHOTO_EXTS)` from `src/lib/photos/types.ts` (Task 4)
- `bytes` ≤ 15728640

Request shapes:
- `startRequestSchema` is a discriminated union on `action`:
  - `{ action: 'start', form: 'quote' | 'business_account', locale, turnstileToken, website: z.literal(''), photos: PhotoRequest[] (0..10) }`
  - `{ action: 'more', quoteId: uuid, submitToken, photos: PhotoRequest[] (1..10) }`
- `submitRequestSchema` is a discriminated union on `form`:
  - `{ form: 'quote', submitToken, fields: quoteFieldsSchema, photos: manifest (1..10) }`
  - `{ form: 'business_account', submitToken, fields: businessAccountSchema, photos: manifest (0..10) }`

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add shared form validation`.

---

### Task 6: Start-request API

**Files:**
- Create: `src/lib/server/turnstile.ts`, `src/lib/server/deps.ts`, `src/lib/server/handlers/start-quote.ts`, `src/app/api/quotes/route.ts`
- Test: `tests/integration/start-quote.test.ts`, `tests/helpers/deps.ts`

**Interfaces:**
- Consumes: Task 4 repo/storage/crypto, `startRequestSchema` (Task 5)
- Produces:
  - `verifyTurnstile(token: string, ip: string, secret: string, fetchFn?: typeof fetch): Promise<boolean>`
  - `type Deps = { db: SupabaseClient; verifyTurnstile: (token: string, ip: string) => Promise<boolean>; email: EmailSender; now: () => Date; ipSalt: string; ownerEmail: string; emailFrom: string; heartbeatUrl: string | null; fetchFn: typeof fetch }`
  - `getDeps(): Deps`
  - `handleStartQuote(req: Request, deps: Deps): Promise<Response>`
  - `SUBMIT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000`
  - Response bodies:
    - Start: `{ quoteId: string; submitToken: string; uploads: UploadTarget[] }`
    - More photos: `{ uploads: UploadTarget[] }`
    - Errors: `{ error: 'invalid' | 'turnstile' | 'rate_limited' | 'token' | 'expired' | 'too_many_photos' }`, with status 400 / 403 / 429 / 401 / 410 / 400

`EmailSender` is declared in Task 7. For this task, add `src/lib/server/email/types.ts` with the interface only.

- [ ] **Step 1: Write the failing tests**

```ts
test('start creates an uploading row with locale and slots', async () => {
  const res = await handleStartQuote(post({ action: 'start', form: 'quote', locale: 'vi', turnstileToken: 't', website: '', photos: [{ ext: 'jpg', thumb: true }] }), deps)
  expect(res.status).toBe(200); const body = await res.json()
  expect(body.uploads[0]).toMatchObject({ n: 0, path: `quotes/${body.quoteId}/0.jpg`, thumbPath: `quotes/${body.quoteId}/0-thumb.jpg` })
  const row = await getQuote(db, body.quoteId); expect(row).toMatchObject({ status: 'uploading', locale: 'vi', kind: 'home' })
  expect(row!.submitTokenHash).toBe(hashToken(body.submitToken))
})
test('honeypot filled → 400 and no row', async () => { /* website: 'http://spam' */ })
test('turnstile failure → 403', async () => { /* deps.verifyTurnstile = async () => false */ })
test('sixth start in an hour from one IP → 429', async () => { /* same x-forwarded-for */ })
test('more photos with the token', async () => { /* start, then action more → n continues at 1 */ })
test('more photos with a wrong token → 401, after 2 hours → 410', async () => { /* deps.now advanced 2h+1s */ })
test('original upload gets no thumb target', async () => { /* { ext: 'heic', thumb: false } → thumbPath null */ })
```

`tests/helpers/deps.ts` exports `testDeps(over?: Partial<Deps>): Deps`, which wires the real local `db`, `verifyTurnstile: async () => true`, a memory email sender, and a fixed `now`. It also exports `post(body, headers?)`, which builds a `Request` to `http://localhost/api/quotes` with `x-forwarded-for`.

- [ ] **Step 2: Run `npm run test:int -- start-quote`**. Expected: FAIL.

- [ ] **Step 3: Implement**

Check in this order:
1. The schema.
2. The honeypot.
3. The rate limit (start only).
4. Turnstile, with the client IP (start only).
5. Create the row, or for more photos load it and check the token, age and status.
6. Reserve the slots and create the targets.

The `kind` at start is `home` for `form: 'quote'` and `business_account` for the business form; the submit can change `home` to `business`. The route file is `export async function POST(req: Request) { return handleStartQuote(req, getDeps()) }`.

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add quote start API with spam checks`.

---

### Task 7: Emails and notifyQuote

**Files:**
- Create: `src/lib/server/email/escape.ts`, `owner-email.ts`, `customer-email.ts`, `resend-sender.ts`, `outbox-sender.ts`, `index.ts`, `src/lib/server/notify.ts`
- Modify: `src/lib/server/email/types.ts`, both dictionaries (the `email` group)
- Test: `tests/unit/emails.test.ts`, `tests/integration/notify.test.ts`, `tests/helpers/memory-sender.ts`

**Interfaces:**
- Produces:
  - `type OutgoingEmail = { to: string; from: string; replyTo?: string; subject: string; html: string; text: string; attachments?: { path: string; filename: string; contentId: string }[]; idempotencyKey: string }`
  - `interface EmailSender { send(e: OutgoingEmail): Promise<{ ok: true } | { ok: false; error: string }> }`
  - Senders:
    - `createResendSender(apiKey: string): EmailSender`: pass `idempotencyKey` as the second argument to `resend.emails.send`, and map `{ error }` to `{ ok: false }`.
    - `createOutboxSender(dir = '.outbox'): EmailSender`: write `<timestamp>-<idempotencyKey with / replaced>.json`.
    - `createEmailSender(): EmailSender`: choose by `EMAIL_TRANSPORT`.
  - `renderOwnerEmail(q: QuoteRow, photos: { n: number; fullUrl: string; thumbUrl: string | null }[], o: { from: string; to: string }): OutgoingEmail`
  - `renderCustomerEmail(q: QuoteRow, t: Dictionary['email'], o: { from: string; replyTo: string; phone: string }): OutgoingEmail | null`
  - `notifyQuote(id: string, deps: Deps): Promise<'notified' | 'retry' | 'failed' | 'skipped'>`
  - `MAX_NOTIFY_ATTEMPTS = 5`, `PHOTO_LINK_SECONDS = 2_592_000`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/unit/emails.test.ts
test('owner email: language line, reply-to, inline thumbs, links, escaping', () => {
  const e = renderOwnerEmail({ ...quote, locale: 'vi', name: '<b>Lan</b>', email: 'lan@example.com' },
    [{ n: 0, fullUrl: 'https://s/0.jpg', thumbUrl: 'https://s/0-thumb.jpg' }, { n: 1, fullUrl: 'https://s/1.heic', thumbUrl: null }], o)
  expect(e.text).toContain('Language: Vietnamese'); expect(e.replyTo).toBe('lan@example.com')
  expect(e.html).toContain('cid:photo-0'); expect(e.html).toContain('href="https://s/1.heic"')
  expect(e.attachments).toEqual([{ path: 'https://s/0-thumb.jpg', filename: 'photo-1.jpg', contentId: 'photo-0' }])
  expect(e.html).not.toContain('<b>Lan</b>'); expect(e.idempotencyKey).toBe(`quote-owner/${quote.id}`)
  expect(e.subject).toBe(`Quote request: Home, ${quote.zip}, <b>Lan</b>`)
})
test('owner email subject for a business account', () => { /* `Business account: ${company}, ${name}` */ })
test('customer email in Vietnamese, none without an address', () => {
  expect(renderCustomerEmail({ ...quote, email: null }, vi.email, o2)).toBeNull()
  const e = renderCustomerEmail({ ...quote, locale: 'vi' }, vi.email, o2)!
  expect(e.subject).toBe(vi.email.subject); expect(e.text).toContain(o2.phone); expect(e.idempotencyKey).toBe(`quote-customer/${quote.id}`)
})

// tests/integration/notify.test.ts (memory sender records sends; can be set to fail)
test('notified after both emails send', async () => { /* submitted quote with email → 'notified', 2 sends, row notified_at set */ })
test('only owner email when no customer email', async () => {})
test('failure keeps it new, fifth failure marks failed', async () => { /* sender fails; results retry×4 then failed; last_error recorded */ })
test('skips rows that are not new', async () => { /* notified row → 'skipped', 0 sends */ })
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.

- [ ] **Step 3: Implement**

**Owner email**
- Written in English, plain and readable in the site colors (navy headings, ink text, 600px max width).
- Field order: kind, name, phone (as a `tel:` link), email, best way to reach, ZIP, address, preferred date, description, then the business fields.
- Photos appear as a grid of 200px-wide thumbnails, each linked to its full-size photo. Photos without a thumbnail appear as "Photo N (open)" links.
- Escape every customer value.

**Customer email**
- Text comes from `email.*` in the customer's dictionary: subject, greeting, what happens next (no time promise), and the phone number. Reply-To is `OWNER_EMAIL`.

**`notifyQuote`**
1. Claim the row (this increments `notify_attempts`) and sign the URLs.
2. Send the owner email, then the customer email if one is given.
3. If both send, mark the row notified. Otherwise record the failure and return `failed` or `retry` based on the status the repo returns.

Idempotency keys keep retries from sending duplicates within Resend's 24-hour window.

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add owner and customer emails and notify`.

---

### Task 8: Submit API

**Files:**
- Create: `src/lib/server/handlers/submit-quote.ts`, `src/app/api/quotes/[id]/submit/route.ts`
- Test: `tests/integration/submit-quote.test.ts`, plus `tests/helpers/quote-flow.ts`:
  - `startAndUpload(count, form?)`: starts a request and really uploads 1x1 JPEGs to each target
  - `manifest(uploads)`
  - `submitReq(body)`

**Interfaces:**
- Consumes: `submitRequestSchema`, `issuesToFieldErrors`, the repo, storage, `notifyQuote`, `Deps`
- Produces:
  - `handleSubmitQuote(req: Request, quoteId: string, deps: Deps): Promise<{ response: Response; afterSend: (() => Promise<unknown>) | null }>`
  - Response bodies:
    - `200 { ok: true }`
    - `400 { error: 'invalid', fields: Record<string, MessageKey> }`
    - `401 { error: 'token' }`, `404 { error: 'not_found' }`, `410 { error: 'expired' }`
    - `409 { error: 'photos_missing', missing: number[] }`

The route:

```ts
export const maxDuration = 30
export async function POST(req: Request, ctx: RouteContext<'/api/quotes/[id]/submit'>) {
  const { id } = await ctx.params
  const { response, afterSend } = await handleSubmitQuote(req, id, getDeps())
  if (afterSend) after(afterSend)
  return response
}
```

- [ ] **Step 1: Write the failing tests**

```ts
test('valid submit saves fields and photos, returns afterSend', async () => {
  const { quoteId, submitToken, uploads } = await startAndUpload(1)   // helper: start + real uploads of 0.jpg and 0-thumb.jpg
  const { response, afterSend } = await handleSubmitQuote(submitReq({ submitToken, photos: manifest(uploads) }), quoteId, deps)
  expect(response.status).toBe(200); expect(afterSend).not.toBeNull()
  const row = await getQuote(db, quoteId); expect(row).toMatchObject({ status: 'new', kind: 'business', zip: '02134', phone: '+15555550100' })
  await afterSend!(); expect(memory.sent).toHaveLength(2)
})
test('second submit with same token is a no-op', async () => { /* second call → 200, afterSend null, still 2 sends total */ })
test('expired token returns 410', async () => { /* deps.now = start + 2h + 1s */ })
test('wrong token → 401, unknown id → 404', async () => {})
test('missing upload → 409 with its index', async () => { /* manifest claims n=0,1 but only 0 uploaded → missing [1] */ })
test('invalid fields → 400 with message keys', async () => { /* zip '123' → fields.zip === 'zip' */ })
test('uploaded files not in the manifest are deleted', async () => { /* upload 0 and 1, submit only 0 → listUploaded lacks 1.jpg */ })
test('business account with no photos', async () => { /* start form business_account with photos [] then submit → kind business_account, company saved */ })
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.

- [ ] **Step 3: Implement**

Order of checks:
1. Schema (400).
2. Load the row (404).
3. Token hash (401).
4. If the status is not `uploading`, return 200 with `afterSend: null`.
5. Age over 2 hours (410).
6. Storage listing against the manifest (409).
7. Remove orphan files.
8. `submitQuote`, mapping fields to columns. `kind` is `fields.kind` for the quote form. For the business form, `material` goes in `description`.
9. Return `afterSend` as `() => notifyQuote(id, deps)`.

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add quote submit API`.

---

### Task 9: Cron routes and heartbeat

**Files:**
- Create: `src/lib/server/handlers/cron.ts`, `src/app/api/cron/notify/route.ts`, `src/app/api/cron/cleanup/route.ts`, `vercel.json`
- Test: `tests/integration/cron.test.ts`

**Interfaces:**
- Produces:
  - `isAuthorizedCron(req: Request, secret: string): boolean`: true only for `authorization: Bearer <secret>` with a non-empty secret
  - `runNotifyRetries(deps): Promise<{ attempted: number; failed: string[] }>`
  - `pingHeartbeat(url: string | null, failed: string[], fetchFn): Promise<void>`:
    - With no failures: `GET url`.
    - With failures: `POST url + '/fail'` with the body `Quote requests that could not be emailed: <ids>. Open Supabase, Table editor, quote_requests, status failed.`
    - Does nothing when the URL is null.
  - `runCleanup(deps): Promise<{ deleted: number }>`
  - `GET` route handlers: 401 when unauthorized, otherwise `200` JSON of the run result. Both set `maxDuration = 60`.

- [ ] **Step 1: Write the failing tests**

```ts
test('cron routes reject missing or wrong secret', () => {
  expect(isAuthorizedCron(new Request('http://x', { headers: { authorization: 'Bearer nope' } }), 's')).toBe(false)
  expect(isAuthorizedCron(new Request('http://x', { headers: { authorization: 'Bearer s' } }), '')).toBe(false)
})
test('retries only rows new for more than 2 minutes', async () => { /* submitted 1 min ago → not attempted; 3 min ago → attempted */ })
test('a row failing for the fifth time is reported to the heartbeat /fail', async () => { /* fetchFn spy sees POST .../fail with the id */ })
test('heartbeat success ping when nothing failed', async () => {})
test('cleanup deletes stale uploads and year-old requests with their files', async () => {
  /* uploading row created 25h ago with a file; notified row created 366 days ago; fresh uploading row →
     first two gone (rows and storage folders), fresh one kept; old rate_limits rows gone */
})
```

- [ ] **Step 2: Run the tests.** Expected: FAIL.

- [ ] **Step 3: Implement.** Write `vercel.json`:

```json
{ "crons": [ { "path": "/api/cron/notify", "schedule": "*/5 * * * *" }, { "path": "/api/cron/cleanup", "schedule": "0 10 * * *" } ] }
```

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add notify retry and cleanup cron jobs`.

---

### Task 10: Browser photo pipeline

**Files:**
- Create:
  - `src/lib/photos/plan.ts`, `src/lib/photos/prepare.ts`, `src/lib/photos/upload.ts`
  - `src/lib/supabase-browser.ts`
  - `src/components/quote/usePhotoUploads.ts`
- Test: `tests/unit/photo-plan.test.ts`

**Interfaces:**
- Consumes: `startRequestSchema` types, `UploadTarget`, `PhotoManifestEntry`
- Produces:
  - `getBrowserSupabase(): SupabaseClient`: a singleton made from the URL and publishable key
  - Constants: `MAX_EDGE = 2000`, `THUMB_EDGE = 400`, `JPEG_QUALITY = 0.82`, `MAX_ORIGINAL_BYTES = 15 * 1024 * 1024`, `MAX_PHOTOS = 10`
  - `fitWithin(w: number, h: number, max: number): { width: number; height: number }`
  - `extOf(f: { name: string; type: string }): PhotoExt | null`
  - `fallbackFor(f: { size: number; name: string; type: string }): { kind: 'original'; ext: PhotoExt } | { kind: 'reject'; reason: 'tooBig' | 'notImage' }`
  - `preparePhoto(file: File): Promise<PreparedPhoto>`, where `PreparedPhoto`:
    - `{ kind: 'resized'; full: Blob; thumb: Blob; width: number; height: number }`
    - `| { kind: 'original'; full: File; ext: PhotoExt }`
    - `| { kind: 'rejected'; reason: 'tooBig' | 'notImage' }`
  - `uploadPrepared(target: UploadTarget, p: PreparedPhoto): Promise<void>`
  - `usePhotoUploads(o: { form: 'quote' | 'business_account'; locale: Locale; getTurnstileToken: () => Promise<string> })`, which returns:
    - `photos: PhotoItem[]`
    - `add(files: FileList | File[]): void`, `remove(id: string): void`, `retry(id: string): void`
    - `pending: number`
    - `ensureSession(): Promise<{ quoteId: string; submitToken: string }>`
    - `manifest(): PhotoManifestEntry[]`
    - `markMissing(ns: number[]): void`
    - `sessionError: 'turnstile' | 'rate_limited' | null`
  - `type PhotoItem = { id: string; name: string; previewUrl: string | null; status: 'preparing' | 'uploading' | 'done' | 'failed' | 'rejected'; error: 'tooBig' | 'notImage' | 'upload' | null; n: number | null }`

- [ ] **Step 1: Write the failing tests**

```ts
test('fitWithin never upscales and keeps ratio', () => {
  expect(fitWithin(4032, 3024, 2000)).toEqual({ width: 2000, height: 1500 })
  expect(fitWithin(3024, 4032, 400)).toEqual({ width: 300, height: 400 })
  expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
})
test('extOf', () => {
  expect(extOf({ name: 'IMG_1.HEIC', type: '' })).toBe('heic'); expect(extOf({ name: 'a.jpeg', type: 'image/jpeg' })).toBe('jpg')
  expect(extOf({ name: 'notes.pdf', type: 'application/pdf' })).toBeNull()
})
test('fallbackFor', () => {
  expect(fallbackFor({ size: 3e6, name: 'a.heic', type: 'image/heic' })).toEqual({ kind: 'original', ext: 'heic' })
  expect(fallbackFor({ size: 16 * 1024 * 1024, name: 'a.heic', type: 'image/heic' })).toEqual({ kind: 'reject', reason: 'tooBig' })
  expect(fallbackFor({ size: 10, name: 'a.txt', type: 'text/plain' })).toEqual({ kind: 'reject', reason: 'notImage' })
})
```

`preparePhoto`, `uploadPrepared` and the hook run only in a browser; Task 11's end-to-end test covers them.

- [ ] **Step 2: Run `npm test -- photo-plan`**. Expected: FAIL.

- [ ] **Step 3: Implement**

**`preparePhoto`**
- Decode with `createImageBitmap(file, { imageOrientation: 'from-image' })`.
- Draw on a canvas at the `fitWithin` size and export with `toBlob('image/jpeg', JPEG_QUALITY)`, once for the full size and once for the thumbnail.
- If decoding throws, return `fallbackFor`.

**`uploadPrepared`**
- Upload with `getBrowserSupabase().storage.from('quote-photos').uploadToSignedUrl(path, token, blob, { contentType })`, then the thumbnail the same way.

**The hook**
- Each photo moves through `preparing`, `uploading` and `done`, or ends at `failed` or `rejected`.
- The first prepared photo calls `ensureSession()`, which POSTs `{action:'start'}` with that photo's slot request. Later photos POST `{action:'more'}`.
- At most 3 uploads run at once.
- `remove` drops the photo from the manifest.
- `retry` re-runs the upload with the same slot.
- A preview URL comes from `URL.createObjectURL`, revoked on remove and unmount.
- Status shows as a thin bar: indeterminate while uploading, full when done. This is a builder call: `uploadToSignedUrl` uses `fetch`, which reports no upload progress, and resized photos are a few hundred KB.

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Commit** with message `add browser photo resize and upload`.

---

### Task 11: Quote form page

**Files:**
- Create:
  - `src/components/Turnstile.tsx`
  - `src/components/quote/QuoteForm.tsx`, `PhotoPicker.tsx`, `FieldError.tsx`
  - `src/app/[lang]/quote/page.tsx`
  - `tests/e2e/global-setup.ts`
- Modify: both dictionaries (the groups `quote` and `formErrors`)
- Test: `tests/e2e/quote.spec.ts`

**Interfaces:**
- Consumes: `usePhotoUploads`, `jobSchema`/`detailsSchema`, `issuesToFieldErrors`, `localePath`, `Header` with `variant="form"`
- Produces:
  - `<Turnstile siteKey onReady={(getToken: () => Promise<string>) => void} />`. It renders explicitly with `appearance: 'interaction-only'`, and `getToken` resolves on the widget's callback.
  - `<QuoteForm locale dict={Dictionary['quote']} errors={Dictionary['formErrors']} initialKind: 'home' | 'business' phone={site.phone} />`
  - `<PhotoPicker photos onAdd onRemove onRetry dict required: boolean />`, which Task 12 reuses
  - Dictionary keys the tests read:
    - `quote`: `photos.add`, `description`, `zip`, `continue`, `name`, `phone`, `email`, `send`, `expired`, `blocked`, `waiting`
    - `sent.title`, `email.subject`

- [ ] **Step 1: Write the failing test** (`phone` project, Pixel 7)

`global-setup.ts` uses Playwright to draw canvases and writes these files to `tests/fixtures/.generated/`:
- `big.jpg`: 4032x3024
- `small.jpg`: 800x600
- `broken.heic`: 2 KB of random bytes
- `notes.txt`

```ts
for (const lang of ['en', 'vi'] as const) test(`quote request end to end (${lang})`, async ({ page }) => {
  const t = lang === 'en' ? en : vi; const base = lang === 'en' ? '' : '/vi'
  await page.goto(`${base}/quote`)
  await page.getByLabel(t.quote.photos.add, { exact: false }).setInputFiles([big, small])
  await page.getByLabel(t.quote.description).fill('Sofa góc, hai tấm nệm')
  await page.getByLabel(t.quote.zip).fill('02134')
  await page.getByRole('button', { name: t.quote.continue }).click()
  await page.getByLabel(t.quote.name).fill('Lan Nguyen'); await page.getByLabel(t.quote.phone).fill('(555) 555-0100')
  await page.getByLabel(t.quote.email).fill('lan@example.com')
  await expect(page.getByRole('button', { name: t.quote.send })).toBeEnabled()
  await page.getByRole('button', { name: t.quote.send }).click()
  await expect(page).toHaveURL(`${base}/quote/sent`)
  await expect(page.locator('h1')).toHaveText(t.sent.title)
  const mails = readOutbox()                 // newest two files in .outbox
  expect(mails.find(m => m.idempotencyKey.startsWith('quote-customer/'))!.subject).toBe(t.email.subject)
  expect(mails.find(m => m.idempotencyKey.startsWith('quote-owner/'))!.text).toContain(lang === 'vi' ? 'Language: Vietnamese' : 'Language: English')
})
test('resized upload is at most 2000px', async () => { /* after upload, download quotes/<id>/0.jpg with the secret key; read JPEG size; long edge 2000 */ })
test('?for=business preselects A business', async ({ page }) => { /* radio checked */ })
test('quote page has no sideways scroll at 320 in both languages', async ({ page }) => { /* /quote and /vi/quote, both steps */ })
test('step 1 errors are shown and focused', async ({ page }) => { /* Continue with nothing → errors for photos, description, zip; first invalid field focused; aria-invalid */ })
test('back keeps step 1 values', async ({ page }) => {})
test('non-image and broken files', async ({ page }) => { /* notes.txt → rejected with notImage text; broken.heic → uploads as original (status done) */ })
test('upload failure can be retried', async ({ page }) => {
  /* page.route('**/storage/v1/object/upload/sign/**', abort once) → photo shows failed + Retry; Send disabled; click Retry → done; Send enabled */
})
test('expired request shows the re-add or call message', async ({ page }) => { /* route the submit to fulfill 410 → message with phone number visible */ })
```

- [ ] **Step 2: Run `npm run test:e2e -- quote`**. Expected: FAIL.

- [ ] **Step 3: Implement**

**Markup**
- Port the card, step bar, choices, drop zone, thumbnail grid and buttons from `design/quote-mockup.html` and the `-vi` version, keeping their classes.
- The step bar keeps `aria-current="step"`. When the step changes, focus moves to the new step's heading.

**Fields**
- The file input accepts `image/*,.heic,.heif` with `multiple`.
- The date input's `min` is the local today.

**Errors**
- Each error text is from `formErrors[key]`, placed under its field with `aria-describedby`.
- A 400 response maps `fields` back onto the inputs.
- A 409 response calls `markMissing`.
- A 410 response shows `quote.expired`, which includes the phone number.
- A 429 or a Turnstile failure shows `quote.blocked`, which also includes the phone number.

**Send button**
- "Send request" is disabled while `pending > 0` or while a submit is in flight. When disabled, `quote.waiting` with the count shows next to it.

**Page**
- The page reads `searchParams.for`.
- Below the card: "Rather talk it through? Call …".

- [ ] **Step 4: Run the tests again.** Expected: PASS.

- [ ] **Step 5: Check the page.** Add `/quote` and `/vi/quote` to `design/lint-waivers.json` with the mockup's quote waivers (`hero-balance`, `screen-word-budget`, `thin-section`), then run `npm run lint:design`. Expected: `blocks=0 ask=0`.

- [ ] **Step 6: Commit** with message `add two-step quote form with photo uploads`.

---

### Task 12: Business account form

**Files:**
- Create: `src/components/business/BusinessForm.tsx`
- Modify: `src/app/[lang]/business/page.tsx`, both dictionaries (the group `businessForm`)
- Test: `tests/e2e/business.spec.ts`

**Interfaces:**
- Consumes: `usePhotoUploads` with `form: 'business_account'`, `PhotoPicker` with `required={false}`, `businessAccountSchema`, `Turnstile`
- Produces: `<BusinessForm locale dict errors phone />`

- [ ] **Step 1: Write the failing test**

```ts
for (const lang of ['en', 'vi'] as const) test(`business account without photos (${lang})`, async ({ page }) => {
  /* fill company, name, phone, email, sites count 2, sites text, frequency weekly, material; submit →
     /quote/sent in that language; owner outbox mail subject starts "Business account:" */
})
test('business account with one photo', async ({ page }) => {})
test('email is required on the business form', async ({ page }) => {})
```

- [ ] **Step 2: Run `npm run test:e2e -- business`**. Expected: FAIL.

- [ ] **Step 3: Implement**

The form is a single step. Fields, in order:
1. Company
2. Contact name
3. Phone
4. Email
5. Number of sites
6. Site addresses or ZIP codes (a textarea)
7. How often: a select with "One time", "Weekly", "Every two weeks", "Monthly", "When we call"
8. What kind of material
9. Photos (optional)
10. Notes

On submit, call `ensureSession()` first, then POST to the submit route with `form: 'business_account'`. On success, go to `/quote/sent`.

- [ ] **Step 4: Run the tests again, then run `npm run lint:design`.** Expected: PASS, and `blocks=0 ask=0`.

- [ ] **Step 5: Commit** with message `add business account form`.

---

### Task 13: Runbook, README and final checks

**Files:**
- Create: `docs/runbook.md`, `README.md`

- [ ] **Step 1: Write `README.md`**
- Local setup: `npm install`, `supabase start`, `supabase db reset`, and `.env.local` from `.env.example` with the keys from `supabase status`.
- `npm run dev`.
- The four test commands.
- Where the emails go locally: `.outbox/`.
- Where owner placeholders live: `src/config/site.ts`.

- [ ] **Step 2: Write `docs/runbook.md`**

Write it for the client, in plain steps, in this order:
1. Buy or confirm the domain.
2. Create a Supabase project. Pick the region nearest the city, because it can't be changed later. Choose the plan: Pro, or Free with the pause risk.
3. Run `supabase link` and `supabase db push`.
4. Create the Resend account and add the domain's DNS records.
5. Create the Cloudflare Turnstile widget for the domain.
6. Create the Healthchecks.io check with a 5-minute period, plus an email or SMS alert.
7. Create the Vercel project on Pro, import the repo, set every variable from `.env.example`, set `CRON_SECRET` to a long random value, and deploy.
8. Point the domain at Vercel.
9. Send a test quote from a phone and confirm both emails.
10. Fill in `src/config/site.ts` and redeploy.
11. What to do when a failure alert arrives: open the Supabase Table editor, look at `quote_requests` where status is failed, and call the customer.

State clearly that the client creates every account and keeps the passwords.

- [ ] **Step 3: Run every check.** Expected: each passes.

```bash
npm test
npm run test:int
npm run test:e2e
npm run build && npm run start -- -p 3100 &
npm run lint:design
```

Also run `npx tsc --noEmit` and `npx next lint`, or ESLint if Next 16 dropped `next lint`. Expected: no errors.

- [ ] **Step 4: Commit** with message `add README and deployment runbook`.
