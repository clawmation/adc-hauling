# ADC Hauling build: decisions and open items

Taken from the build ledger on 2026-12-22, after the final review. The plan is `docs/superpowers/plans/2026-12-21-adc-hauling-website.md`; the spec is `docs/superpowers/specs/2026-12-21-adc-hauling-website-design.md`. Each ruling below changed or settled something the plan left open, with its cost if it turns out wrong.

## Open before launch (from the final re-review)

- Final: parked — R1 open Turnstile challenge has no ceiling of ours; if Cloudflare never fires timeout-callback under refresh-timeout:auto, the photo stays "Uploading" and the business form stays "Sending…" — Ruling: real and worth fixing before launch (add 'refresh-timeout':'never' and a ceiling pause can't stop, e.g. 5 min); surfaced to the user as the first follow-up rather than a second fix wave.
- Final: parked — R2 hint/scroll can fire when no token is awaited (after our 50 s timer, or an auto re-challenge), pulling the page away from the error to a box that does nothing — Ruling: real, fix with R1 (early return when !waiting).
- Final: parked — R3 on tiles under 80 px the failed tile's Retry button loses the file name for screen readers (display:none) — Ruling: real, fix with R1 (visually-hidden clip or aria-label).
- Final: parked — R4 launch gate trims EMAIL_TRANSPORT but the runtime doesn't, so "resend " passes the gate then throws — Ruling: real, low likelihood, fix with R1.
- Final: parked — R5 language switch on /quote/sent?for=business drops the query and shows home copy — Ruling: real, fix with R1.
- Final: parked — R6 README line 11 "never delete data by hand" contradicts the new line 28 / runbook single-request deletion — Ruling: real, docs, fix with R1; also runbook :107 "redeploy" wording.

## Rulings, in the order they were made

- R1: Skip `git init`; the repo exists and work goes on branch adc-hauling-website. Cost if wrong: none.
- R2: Task 1 writes `.env.example` with `NEXT_PUBLIC_SITE_URL=http://localhost:3100` only; Task 4 Step 6 completes it. Cost if wrong: one extra edit in T4.
- R3: Task 2 creates a minimal placeholder `src/app/[lang]/page.tsx` (header, footer, one h1 from the dictionary, generateMetadata via pageMetadata) so the shell test has a page; Task 3 replaces it with the full home page. Cost if wrong: a throwaway file.
- R4: Task 6's `getDeps().email` is a sender that returns `{ ok: false, error: 'email sender not set up yet' }`; Task 7 replaces it with `createEmailSender()`. Cost if wrong: none, T7 owns the real sender.
- R5: Task 6 creates `tests/helpers/memory-sender.ts` (records sends in `sent`, can be set to fail); Task 7 reuses or extends it. Cost if wrong: a moved file.
- R6: Integration tests need a Supabase. Pending user choice (Colima/Docker local, or a hosted dev project). If hosted: tests refuse to run unless `SUPABASE_TEST_PROJECT=dev` is set, and never against the production project. Decide before dispatching T4.
- R7: Comment-only test bodies in the plan describe the assertions to write; implementers write real assertions, never empty tests.
## Rulings
- Task 1: implementer DONE_WITH_CONCERNS (ee91120). Concerns are observations: cacheComponents/partialPrefetching removed from next.config (Ruling R8: keep standard App Router, matches plan; cost if wrong: re-enable later), "type":"module", @types/node 24, AGENTS.md committed, `.omc/` untracked (Ruling R9: Task 2 adds `.omc/` to .gitignore).
- Ruling R10: Run Task 5 (validation, no DB) before Task 4 while the user decides Docker vs hosted dev Supabase. Task 5 creates src/lib/photos/types.ts (PHOTO_EXTS, PhotoExt) that the plan assigned to Task 4; Task 4 then consumes it. Cost if wrong: none, same file and content.
- Task 5: Ruling: reviewer ⚠️ "material has no column" — plan Task 8 step 8 already maps business `material` into `description`. No change; carry into Task 8 dispatch. Cost if wrong: one column later.
- Ruling R6 (resolved): user chose a free hosted Supabase project for development (2026-12-21). The user creates it, fills .env.local (URL, publishable key, secret key; SUPABASE_TEST_PROJECT=dev) and runs `supabase login` + `supabase link --project-ref <ref>` themselves (DB password stays in their keychain; agents never see it). Agents apply migrations with `supabase db push` (linked), never `db reset --linked`. Integration tests and helpers that wipe data must refuse unless SUPABASE_TEST_PROJECT=dev and the URL host ends in .supabase.co or is localhost. scripts/with-local-env.mjs loads .env.local (process.loadEnvFile) instead of `supabase status`. Cost if wrong: a dev project slot on the free plan.
- Ruling R11: controller ran `supabase init` (uncommitted supabase/config.toml) so the user can link before Task 4; Task 4 commits it. Cost if wrong: none, same generated file.
- Ruling R6 amended: user's global `supabase login` belongs to another account for another project; do NOT run `supabase login`/`logout`. The CLI gets SUPABASE_ACCESS_TOKEN from .env.local (user fills it) and every supabase CLI call goes through a wrapper that loads .env.local; refuse to run if the token or ref is missing so it never falls back to the other account. Dev project ref: xwxjcrigxjaaypsgorsn (from the public URL). Guard: URL ref must equal the linked ref.
- Ruling R6 (final, user 2026-12-21: "there is no dev for this, just do it for prod"): the linked project xwxjcrigxjaaypsgorsn IS PRODUCTION and the only project. No real data yet (site not live). Consequences, binding on Tasks 4-13:
- Ruling R12 (e2e on production): any e2e test that writes data (Tasks 11, 12) must run the same three-way guard, tag its rows (name/ip marker), delete exactly its rows and photo folders afterwards, and never leave rows 'new' or 'failed'. Task 8 rejects duplicate photo n with 400. Cost if wrong: test rows in prod the owner could see.
- Ruling R13: PhotoRequest is { ext, thumb } with no `n` (plan Task 6 test sends no n; Task 5 guessed n). The server assigns photo numbers from reservePhotoSlots. Task 6 drops `n` from photoRequestSchema and updates the Task 5 tests. PhotoManifestEntry (submit) keeps n. Cost if wrong: one schema field.
- Task 6: Ruling R14 (storage amplification): (a) Task 9 cleanup deletes 'uploading' rows + folders older than 3 h (tokens/URLs die at 2 h) instead of 24 h; Task 9 must make the privacy page's unfinished-upload wording match the real worst case with the daily cron. (b) Task 13 runbook: set a Supabase usage alert and state the free-plan storage limit. (c) Slot cap and 15 MB bucket limit unchanged (originals need 15 MB). Cost if wrong: a little more cron work; abuse still possible but bounded and visible.
- Task 6: Ruling: sweep ages rows by the marker's timestamp and strict pattern test-<ms>-<8hex> (stricter than decision 5, justified because tests backdate created_at). Accepted.
- Ruling R15 (notify delivery design, supersedes plan's fixed idempotency keys): Resend's error caching is undocumented, so don't depend on it.
- Ruling: Task 7 minors 3 (two-step recordNotifyFailure), 4 (markNotified vs failExhausted), 5 (errors after claim unrecorded) are folded into the R15 fix because the same functions are rewritten.
- Task 7: Ruling: U+00A0 heading joins are a page rule; not required in emails.
- Ruling R16: orphan removal moves after submitQuote returns true, best-effort (catch, log e.name only). Spec's "leftovers deleted" still holds. Cost if wrong: an orphan file survives until the 12-month purge.
- Ruling R17: (a) Task 8 tests run afterSend right after assertions (valid submit, business no photos, uppercase id) instead of quarantine where possible; (b) Task 9: listDueForNotify, failExhausted and claimForNotify exclude rows with ip_hash like 'test-%' (real hashes are 64 hex; sweep removes test rows). Cost if wrong: test knowledge in a prod query (one filter).
- Task 8: Ruling: keep photosMin/photosMax messages on a bare 'photos' error (meaningful to the form); only other photos.* errors map to 'required'.
- Ruling R18 (row scope, needed because tests share the production DB): runNotifyRetries in a test must never claim a real customer row (memory sender would mark it notified with no real email = silent loss). Repo list functions listDueForNotify, failExhausted, listQuotesToDelete, deleteOldRateLimits take a required scope: { kind: 'live' } | { kind: 'test'; marker }. Live notify queries exclude ip_hash like 'test-%' (R17b); live cleanup covers all rows (also clears stale test rows). Test scope matches only ip_hash like '<marker>%'. Deps gets `scope` (getDeps → live; testDeps → test marker). Existing repo tests switch to marker scope (removes the failExhausted(2999) window). Cost if wrong: a scope param in prod code.
- Ruling R14 amended: cleanup cron runs hourly ("0 * * * *"), deleting 'uploading' rows older than 3 h; privacy text "24 hours" stays true as an upper bound. Spec said daily; hourly is cheap on Pro and limits storage abuse.
- Ruling R19: notify cron processes at most 20 rows per run; Resend send gets a 20 s timeout (→ { ok:false, error:'timeout' }); heartbeat fetch gets a 10 s timeout and its failure is logged, not thrown. Each row's notifyQuote is caught so one failure doesn't stop the batch. Reported ids = rows that became failed in this run (notify results + failExhausted), not every historic failed row.
- Ruling R14 amended again (controller error): last 'more' signing is at start+2h and each upload URL lives 2h, so uploads can land until start+4h. Cleanup threshold for 'uploading' rows becomes 5 h (not 3 h). Hourly cron → worst case ~6 h, still within the privacy page's 24 hours. Accept the 30 s integration timeout.
- Ruling R20 (I2): durable failure reporting. Additive migration adds quote_requests.failure_reported_at timestamptz. reportFailures(deps, now): rows status='failed' and failure_reported_at is null (scope-filtered like notify: live excludes test-, test = marker), up to 50, POST /fail with ids; stamp only after 2xx; null HEARTBEAT_URL → stamp nothing. runNotifyRetries: failExhausted → reportFailures → loop → reportFailures; GET success only if the run finished, nothing was reported and every report call succeeded. Spec intent "reports any failed row" kept; each row reported once after a confirmed delivery. Cost if wrong: one column, one extra query per run.
- Ruling R19 amended (I1): Resend send timeout 10 s (not 20 s), so a row is ≤ 20 s and the submit route's afterSend fits its 30 s maxDuration; notify loop starts no new row after 20 s of run time (worst ≈ 20 + 20 + report ≈ 52 s < 60 s). Fix the NOTIFY_BATCH comment. Cost if wrong: a slow-but-alive Resend call times out at 10 s and is retried (possible duplicate).
- Ruling R21 (Task 10 hook): sessionError gains 'expired' ('more' answering 401/410 means the 2 h request is gone; Task 11 tells the user to reload). add() returns the number of files it ignored past MAX_PHOTOS (Task 11 shows a message). ensureSession is single-flight and resets on failure. Concurrency limiter and single-flight live in a pure module with unit tests. contentType comes from ext (Task 8 deferred). Cost if wrong: small interface change for Task 11.
- Ruling: accept start with photos: [] and every photo via 'more' (deviates from brief's "first photo rides on start") — one code path, no race between start and the first slot, and the business form needs a zero-photo start anyway — costs one extra request per request.
- Ruling R22 (Task 11 e2e on production DB, extends R12): rows come from the real server, so their ip_hash is a real-looking hash. The e2e (a) runs the three-way guard and the stale sweep in Playwright global-setup; (b) gives each test its own documentation-range IP by adding x-forwarded-for only to same-origin /api/quotes requests (page.route continue), so the 5 starts/hour limit never trips across runs and rate_limits cleanup is exact (hashIp(ip, IP_HASH_SALT) rows only); (c) captures quoteId from the start response and immediately stamps ip_hash = `${marker}:e2e` and tracks it; (d) end-to-end tests wait until the row is 'notified' (outbox sender) before finishing; (e) afterAll deletes tracked rows, their folders, those rate_limits rows, and the .outbox files matching tracked ids; (f) outbox mails are matched by quote id in the idempotency key, never "newest two"; (g) quote.spec runs in the phone project only. No production code learns about tests. Cost if wrong: e2e harness complexity.
- Ruling R23 (Task 11 copy): 'expired' message is remedy-first ("add your photos again and send, or call"), so it also covers too_many_photos, which the hook maps to sessionError 'expired'. Form calls resetSession() on 410/401/404 at submit and on sessionError 'expired'; text fields are kept, photos cleared.
- Ruling: frequency label for as_needed becomes "As needed" / "Khi cần" (the plan's "When we call" reads as the customer calling; the label was my plan's builder call, not the user's or spec's wording) — cost if wrong: one dictionary string.
- Ruling R24 (Task 13): README describes the real setup, not the plan's local-Docker one: one hosted project that is production; `supabase start`/`db reset` never used; migrations via `npm run db:push` after `-- --dry-run`; tests guarded and self-cleaning against that project; never `supabase login`. The plan's README step predates R6.
- Ruling R25 (Task 13): add a launch gate — `scripts/check-launch.mjs` fails the build when VERCEL_ENV=production and src/config/site.ts still has placeholder values (555 phone, example.com email, bracketed service area); wired as `prebuild`; no-op elsewhere; unit-tested. Prevents a live site showing a fake phone number. Cost if wrong: first prod deploy blocked until site.ts is filled, which is intended.
- Ruling R26 (Task 13): runbook scopes the Supabase, Resend, Turnstile secret, CRON_SECRET, IP_HASH_SALT and HEARTBEAT_URL variables to the Production environment only, so preview deployments can't write rows or send mail; implementer verifies a build without them still succeeds and documents what previews can and can't do.
- Ruling R27: Turnstile fix is in code (before-interactive-callback scrolls into view with a hint; attempt timer paused while interactive) plus runbook keeps Managed mode — the customer must see the challenge; switching to Invisible mode alone could fail challenged visitors silently — cost if wrong: small UI addition on a rare path.
- Ruling R28: launch gate also checks production env when VERCEL_ENV=production (site URL https and not localhost, EMAIL_TRANSPORT=resend, no Turnstile test keys, no example.com sender/owner, required vars present), names only, never values; secrets checked only if Vercel docs confirm Sensitive vars reach the build — a missed setting should stop the build, not rely on a checklist — cost if wrong: a production deploy blocked until a variable is set, which is intended; if Sensitive vars weren't visible at build the gate would block forever, hence the docs check.
- Ruling R29: /business uses the full header — spec line 80 gives every page except /quote the full header; plan line 403 deviated without a stated reason — cost if wrong: one prop.
- Ruling R30: per-photo upload percentage (spec line 132) deferred — tiles show a status per photo; byte progress needs replacing supabase-js uploads with XHR, reopening the tested upload path (withType relabel, timeouts); resized photos are a few hundred KB — cost if wrong: slow-connection customers can't see how far a photo has got.
- Ruling R31: doNotTake null joins the launch gate (not hidden) — keeps the spec's visible placeholder before launch and blocks it at launch, consistent with R25 — cost if wrong: owner must list items not taken before going live.

## Deferred minor findings

Small issues task reviewers set aside. The final review triaged them; the ones it said to fix before launch were fixed in the final fix wave (commits 96ecdff..0e37e48).

- Task 2: minor (deferred): JSON-LD areaServed publishes the "[Service area to be confirmed]" placeholder; omit while placeholder.
- Task 2: minor (deferred): 'http://localhost:3100' fallback duplicated in layout/robots/sitemap; production with missing env would emit localhost URLs. Centralize + throw in production.
- Task 2: minor (deferred): JSON-LD JSON.stringify not escaping '<'.
- Task 2: minor (deferred): Header `path` prop defaults to '/'; pages that forget it get a wrong lang link. (Task 3 dispatch must pass path.)
- Task 2: minor (deferred): LangLink `as Locale` cast.
- Task 2: minor (deferred): shell e2e lacks footer/form-header-phone/404-text checks.
- Task 2: minor (deferred): footer year frozen at build time.
- Task 2: minor (deferred): shell font test would still pass if a :root --sans literal returned; document.fonts.check half is a no-op.
- Task 3: minor (deferred): lint-waivers screen-word-budget reasons stale (EN matches nothing; VI reason talks about lists but waives h1).
- Task 3: minor (deferred): lint-pages.mjs accepts 404 for every page, only /nope keys should 404.
- Task 3: minor (deferred): lint-pages.mjs get() error message misleading for asset fetch failures.
- Task 3: minor (deferred): aria-current="page" on Get a quote for /quote/sent is semantically doubtful (lint appeasement).
- Task 3: minor (deferred): residential key={item} may collide on duplicate owner entries.
- Task 3: minor (deferred): static waivers live as source comments outside lint-waivers.json; lint:design needs local gstack (add README line, T13).
- Task 3: minor (deferred): Vietnamese term mismatch "công ty quản lý bất động sản" vs "quản lý nhà cho thuê".
- Task 3: minor (deferred): page-level notFound() serves empty-body shell in raw HTML (client renders 404; head localized). Later pages calling notFound() should also call it in generateMetadata. [lang]/not-found path has no committed test.
- Task 5: minor (deferred): quoteFieldsSchema spreads jobSchema.shape so its date floor is bound to the real clock (consider makeQuoteFieldsSchema(now)).
- Task 5: minor (deferred): leading '+' stripped, so +5555550100 becomes +15555550100 (US-only reading; add comment).
- Task 5: minor (deferred): preferredDate output string|undefined; Task 8 must map undefined to null.
- Task 5: minor (deferred): untested name/address tooLong, business invalid email, photoRequest n out of range.
- Task 5: minor (deferred): photoNumber max 999 arbitrary; tie to slot limit.
- Task 5: minor (deferred): photoManifestSchema exported but unused.
- Task 4: minor (deferred): deleteOldRateLimits test deletes by cutoff (subset of prod cleanup); add exemption comment.
- Task 4: minor (deferred → Task 6): bucket allowed_mime_types image/* admits svg (plan-mandated); new migration with explicit list.
- Task 4: minor (deferred → Task 13): .env.example CRON_SECRET/IP_HASH_SALT keep guessable placeholders; leave empty + runbook note to generate.
- Task 4: minor (deferred → Task 6): reserve_photo_slots ignores status; add `and status='uploading'` + custom errcode (P0030) for slot limit instead of message match (same new migration).
- Task 4: minor (deferred → Task 7): markNotified lacks status filter; recordNotifyFailure returns computed status even when update matched nothing.
- Task 4: minor (deferred → Task 6): guard only applies to files importing tests/helpers/db.ts; make it structural (vitest setupFiles for test:int).
- Task 4: minor (deferred → Task 6): killed run can leave backdated 'new' test rows; add start-of-run sweep of ip_hash like 'test-%' rows older than 1h.
- Task 4: minor (deferred → Task 6): photoPath/thumbPath/folder don't validate inputs; Task 6 must build paths from reservePhotoSlots results, never client n.
- Task 4: minor (deferred): config.toml is stock local template (signups on); runbook note to disable signups in dashboard (Task 13).
- Task 4: minor (deferred): wrapper passes whole env to CLI; refFromUrl duplicated; no spawn 'error' handler.
- Task 4: minor (deferred → Task 7/9): EnvName includes optional RESEND_API_KEY/HEARTBEAT_URL; add optionalEnv.
- Task 4: minor (deferred): wrapper doesn't scrub env vars like SUPABASE_DB_PASSWORD/SUPABASE_PROJECT_ID; `db push --include-all` allowed by design (use deliberately).
- Task 6: minor (deferred → Task 9): partial failure after reservePhotoSlots wastes slots / leaves orphan uploading row; 3 h cleanup covers it.
- Task 6: minor (deferred → Task 8): expiry check `age > TTL` passes on NaN; use `!(age <= TTL)` in both start and submit. Token compare not constant-time; use timingSafeEqual on hex hashes in both.
- Task 6: minor (deferred): rate-limit key is exact IP; IPv6 /64 rotation; 'unknown' shared bucket; relies on Vercel XFF overwrite (document).
- Task 6: minor (deferred): no test pins rate-limit-before-Turnstile (count verifyTurnstile calls on 429); NotUploadingError→410 catch untested.
- Task 6: minor (deferred → Task 8): start-quote.test.ts:183 submitted row has a real HMAC ip_hash, invisible to the sweep; set ip_hash to `${marker}:handler` before submitQuote. Same pattern for Task 8 tests.
- Task 6: minor (deferred → Task 10): set upload contentType from ext, not File.type (HEIC reports empty/octet-stream).
- Task 6: minor (deferred): Turnstile hostname/action not checked.
- Task 6: minor (deferred → Task 7): memory sender needs a failWith option for the notify failure test.
- Task 7: minor (deferred): last_error redacts emails but not URLs/tokens.
- Task 7: minor (deferred): customer email tel: link drops +1; use site.phone.tel.
- Task 7: minor (deferred → Task 13): real emails will carry placeholder phone (555) 555-0100; launch gate.
- Task 7: minor (deferred): oneLine strips only CR/LF; also strip other control chars, U+0085, U+2028/2029.
- Task 7: minor (deferred): lang attr unescaped (typed enum, safe).
- Task 7: minor (deferred): notify.test.ts:165 ignores submitQuote result; .outbox test lacks try/finally.
- Task 7: minor (deferred → Task 8/9): Resend send has no timeout and no maxDuration is set, so a hung send can outlive the 4-min lease (duplicate or false failure, never loss). Bound sends (~30 s) and set maxDuration < 240 s on submit and cron routes.
- Task 7: minor (deferred): notifyQuote catch-all logs nothing; add a redacted console.error.
- Task 7: minor (deferred → Task 8/9): notifyQuote can reject if the failure RPC throws; callers (after(), cron) must catch.
- Task 7: minor (deferred → Task 9): listDueForNotify relies on caller cutoff; enforce submitted_at <= now inside.
- Task 7: minor (deferred): markNotified keeps last_error; clear it or document as history.
- Task 7: minor (deferred): record_notify_failure hardcodes 5.
- Task 7: minor (deferred): repo.test failExhausted(2999) could catch a real exhausted row in a ms window after its guard; add an ids filter for tests.
- Task 7: minor (deferred → Task 13): EMAIL_TRANSPORT=resend required on Vercel (wrong value now blocks quote start); VERCEL_ENV must be exposed; previews write real rows.
- Task 7: minor (deferred): bad customer address ends a delivered request 'failed'; failure report could separate owner-notified vs customer-failed.
- Task 8: minor (deferred): non-JSON body returns fields {'': 'required'}.
- Task 8: minor (deferred): inTime/SUBMIT_TOKEN_TTL_MS live in start handler; move to shared module.
- Task 8: minor (deferred): signed upload tokens (upsert:true) stay valid 2h after submit; late upload never cleaned until 12-month purge.
- Task 8: minor (deferred): test gaps: other request's files survive orphan removal (integration); submitQuote→false branch; n=30 not isolating MAX_PHOTO_N.
- Task 8: minor (deferred): client width/height/bytes stored unchecked.
- Task 8: minor (deferred → Task 11): kind lives in quoteFieldsSchema not jobSchema; step 1 can't flag it.
- Task 8: minor (deferred): duplicate JPEG fixture; no rate limit on submit.
- Task 8: minor (deferred): a failing assertion before afterSend could leave a row 'new' (tiny window, only on failure).
- Task 8: minor (deferred): no unit test that a too-many/too-few photos list keeps photosMin/photosMax through fieldErrors.
- Task 9: minor (deferred): M1 cleanup aborts on one bad row and skips rate-limit cleanup; no order, no heartbeat (24 h privacy promise could silently break) — flag for final review.
- Task 9: minor (deferred): M2 `${url}/fail` breaks on trailing slash or query; validate HEARTBEAT_URL.
- Task 9: minor (deferred): M3 in-lease and exhausted rows use batch slots (filter attempts < 5 and lease in list query).
- Task 9: minor (deferred): M4 inScope treats unknown kind as live; throw unless 'live'.
- Task 9: minor (deferred): M5 cron "already-failed not re-reported" test confounded by 2999 dates.
- Task 9: minor (deferred): M6 live failExhausted lease half (repeated or= params ANDed) not pinned by a test.
- Task 9: minor (deferred): M7 isolation test would pass under live scope too.
- Task 9: minor (deferred): M8 deleteQuotes deletes by id without re-checking; M9 heartbeat body not consumed.
- Task 9: minor (deferred → Task 13): HEARTBEAT_URL unset means failures are never reported; runbook must require it.
- Task 9: minor (deferred): `failed` in the route JSON can list an id twice when a stamp fails after 2xx (dedupe with Set).
- Task 9: minor (deferred): RUN_BUDGET_MS comment overstates margin (~50 s + DB calls).
- Task 9: minor (deferred): repo.test live listUnreportedFailures assertion passes vacuously once prod has ≥50 failures; no null-ip_hash failed-row check.
- Task 9: minor (deferred): markFailuresReported lacks .eq('status','failed').
- Task 9: minor (deferred → Task 13 runbook): Healthchecks notifies on state change only; a second /fail while already down reaches the log, not the inbox. Runbook: on any alert, review every failed row, not only listed ids. HEARTBEAT_URL must have no trailing slash or query.
- Task 9: minor (deferred → final review): owner email attaches thumbnails by URL; if Resend fetches them inside the send, a 10 s timeout can cause duplicates or a false 'failed'. Consider inline signed <img> links instead of attachments.
- Task 9: minor (deferred): plan text still names pingHeartbeat (replaced by reportFailures/sendHeartbeat per R20).
- Task 10: minor (deferred → Task 11 dispatch): M2 three full-resolution decodes at once (~576 MB on 48 MP) can crash older iPhones; prepare limiter of 1.
- Task 10: minor (deferred → Task 11 dispatch): M3 no fresh session after 'expired' (session ref never cleared); expose resetSession or clear on expired.
- Task 10: minor (deferred → Task 11 dispatch): M4 too_many_photos (30 slots used) not surfaced; generic 'upload' failure forever.
- Task 10: minor (deferred): M1 object URL leak and uploads continue after unmount (dispose flag).
- Task 10: minor (deferred): M5 resized photo with no thumb target silently skips thumb while manifest says thumb:true.
- Task 10: minor (deferred): M6 start/more 200 bodies not validated.
- Task 10: minor (deferred): M7 `Record`/`process` shadow built-ins; M8 UploadTarget imported from server-only module (move to photos/types.ts); M9 duplicated MAX_PHOTOS/MAX_ORIGINAL_BYTES.
- Task 10: minor (deferred): M10 transparent PNG turns black (fill white); thumb drawn from full bitmap (aliasing). M11 expired signed upload URL shows generic error.
- Task 10: minor (deferred): withType test checks size not bytes; hook logic (inFlight, latch, retryAll) has no unit tests; aborted 'more' after server reserve leaks a slot.
- Task 11: minor (deferred → final review): M1 no Playwright test timeout (30 s default) vs 60 s expects and 30 s waitNotified.
- Task 11: minor (deferred → final review): M3 interactive Turnstile challenge rendered at form bottom with no before-interactive-callback; customer may never see it.
- Task 11: minor (deferred → final review): M4 sessionError 'expired' path doesn't goTo(1) (410 path does).
- Task 11: minor (deferred → final review): M5 unhandled 400/409 shapes show "check your connection".
- Task 11: minor (deferred): M6 kind has no FieldError; contactPref radios lack aria-invalid. M7 step 1 lacks live region; ignored-note role=status mounts with content; step-bar ol unnamed.
- Task 11: minor (deferred → final review): M8 tile badges ellipsize at 320 px.
- Task 11: minor (deferred): M9 stale uploads after resetSession hold slots until storage timeout (AbortController per generation). M10 testIp octets invalid at parallelIndex ≥ 16; concurrent e2e runs share IPs.
- Task 11: minor (deferred → final review): M11 Vietnamese polish: "gọi cho chúng tôi theo số {phone}"; "đã hết hạn" instead of "quá thời gian chờ".
- Task 11: minor (deferred): cleanup noise (misleading extra rate_limits message when its delete throws; missing salt skips all deletes); focus not restored to Send after an unlock on failure.
- Task 12: minor (deferred → final review): unknown-field 400 shows "check your connection" (same as QuoteForm M5).
- Task 12: minor (deferred): stays locked if router.push fails after 200 (matches QuoteForm).
- Task 12: minor (deferred → final review): vi businessForm short labels/hints lack U+00A0 joins (plan rule); may wrap awkwardly at 320 px.
- Task 12: minor (deferred): expired/blocked/network/sending/waiting strings duplicated between quote and businessForm.
- Task 12: minor (deferred): no e2e for blocked zero-photo start then resend, or the 5xx message.
- Task 13: minor (deferred): runbook doesn't say Vercel sends CRON_SECRET as an Authorization Bearer header (harmless).
- Task 13: minor (deferred): launch gate covers only phone/email/service area; doNotTake and Google Business Profile are a manual runbook check (as R25 specified).
- Task 13: minor (deferred): check-launch test imports .mjs from TS; typecheck reported clean.
- Final review: minor (deferred): Playwright e2e and design lint run against prod; phone header hides Business/Residential/Contact and 32 px language link come from the approved mockup (client's call); no CSP/security headers; no alert on 5xx start/submit; IPv6 /64 rate-limit rotation (accepted L134).
- Final: minor (deferred): Turnstile script loaded without window.turnstile keeps a rejected promise for the page's life (out of fix diff).
- Final: minor (deferred): a start from before resetSession can spend the shared Turnstile token and leave an orphan row; existing shared-token design.

## Changes after the build (2026-12-22, asked for by the client)

These replace the matching parts of the spec, the plan and the rulings above.

- Cloudflare Turnstile is removed. The limit of 5 starts an hour per IP address stays. Both forms now have a real hidden `website` field; before, the server checked for one that no form had. Parked items R1 and R2 no longer apply.
- Email is off in production until `EMAIL_TRANSPORT=resend` is set. The launch check asks for the email and Healthchecks variables only then, and compares the value untrimmed (parked item R4).
- A request no send was tried for is emailed only within 24 hours of being submitted.
- The site deploys on Vercel Hobby until the client upgrades: `vercel.json` has only the cleanup job, once a day, and the privacy page says 2 days for unsent photos. The client was told that Hobby is for non-commercial use.
- The README now agrees with itself on deleting data (parked item R6).
- Placeholders in `site.ts` no longer stop a production deploy; the build log lists them. `NEXT_PUBLIC_SITE_URL` is optional.
- The quote form requires the ZIP code, name and phone, at the client's request, so there is always a way to reach the customer. Email is required only when it is the chosen way to be reached. Photos and everything else are optional; emails and dates are still checked when given. The business account form keeps its required fields.
- Spanish at `/es`, at the client's request. The header's language link is now a menu with all three languages. A new language needs a dictionary, its entries in `locales.ts`, `site.ts`, `seo.ts` and `owner-email.ts`, and a migration widening `quote_requests_locale_check`, pushed before the site goes live.
- At the client's request the privacy page no longer lists who handles data (Supabase, Vercel, Resend, Vercel Analytics), and the email is not shown beside the company name (footer, structured data). It stays on the privacy page for deletion requests.
