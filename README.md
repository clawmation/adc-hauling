# ADC Hauling website

A three-language (English, Spanish and Vietnamese) marketing site and photo quote form for ADC Hauling, built with Next.js 16 on Vercel and Supabase. Each quote request is saved with its photos. Email is off until it is set up; once it is on, each request is emailed to the owner, and one that cannot be emailed is flagged for a phone call, not dropped.

Setting up the live site is covered in [docs/runbook.md](docs/runbook.md). This file is for working on the code.

## Read this first: the database is production

There is one Supabase project, and it is the live one. There is no local or development database. So:

- Never run `supabase db reset` or `supabase login`, and never truncate a table or delete data in bulk. The only deletion by hand is one request at a time, as the runbook describes.
- Run the Supabase CLI only through `scripts/supabase.mjs`. It loads `.env.local`, checks that the linked project is the one in `NEXT_PUBLIC_SUPABASE_URL`, and refuses `login`, `logout`, `reset`, `delete`, `rm`, `repair` and `config`.
- Migrations only add. Never edit a migration that has been pushed.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in these values. Every other variable gets a test default from `scripts/with-local-env.mjs`, which is used by the test commands.
   - `NEXT_PUBLIC_SUPABASE_URL`: Supabase dashboard, your project, Connect.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`: Supabase dashboard, Settings, API Keys.
   - `SUPABASE_ACCESS_TOKEN`: Supabase dashboard, Account, Access Tokens. Used only by `npm run db:push`.
   - `SUPABASE_TEST_PROJECT`: the project ref, which is the part of the project URL before `.supabase.co`.
3. Link the project: `node scripts/supabase.mjs link --project-ref <ref>`, with the same ref as `SUPABASE_TEST_PROJECT`. The wrapper accepts only the project in `NEXT_PUBLIC_SUPABASE_URL`. This creates `supabase/.temp/project-ref`, which the wrapper and the test guards read. Without it, `db:push` and the test commands refuse to run.
4. `npm run dev` starts the site.

Emails are not sent in development. They are written as JSON files to `.outbox/`.

Careful: a form sent under `npm run dev` is a real, untagged request in the production database, with its photos, and no test cleanup removes it; once email is on, if its own send does not finish, the live retry job emails it to the owner. Remove one as in [When a customer asks us to delete their data](docs/runbook.md#when-a-customer-asks-us-to-delete-their-data), folder first, then row.

## Migrations

1. Create the file: `node scripts/supabase.mjs migration new <name>`. The name uses lowercase letters, digits and underscores.
2. Write additive SQL in the new file under `supabase/migrations/`.
3. Preview: `npm run db:push -- --dry-run`.
4. Apply: `npm run db:push`.

## Checks

| Command | What it runs |
| --- | --- |
| `npm test` | Unit tests. No network. |
| `npm run typecheck` | `next typegen`, then `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm run test:int` | Integration tests against the Supabase project. |
| `npm run test:e2e` | Playwright tests in a browser. |
| `npm run lint:design` | Design lint of every page in both languages. Needs gstack installed locally (`~/.claude/skills/gstack`) and the production server running on port 3100: `npm run build && npm run start -- -p 3100`. |

About the integration and e2e tests:

- They write to the production project. Every run needs the Supabase variables in `.env.local`.
- They are guarded. They stop unless `SUPABASE_TEST_PROJECT`, the project in `NEXT_PUBLIC_SUPABASE_URL` and the linked project (`supabase/.temp/project-ref`) are all the same.
- Each run tags its own rows and deletes exactly those. It never clears the tables.
- They send no email. Mail goes to `.outbox/`.
- Once real customers use the site, create a separate Supabase project for tests and point `.env.local` at it.

## Owner details

The phone number, email, service area and the list of items ADC does not take are in `src/config/site.ts`. Values marked PLACEHOLDER are not confirmed. A production build on Vercel warns while the phone, email, service area or list of items not taken is still a placeholder, and stops while a production environment variable is missing or still a local test value. The email variables count only once `EMAIL_TRANSPORT` is `resend` (`scripts/check-launch.mjs`, run by `npm run build`; it prints variable names, never values). It does nothing in any other environment.
