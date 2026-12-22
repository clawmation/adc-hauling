# Accounts: the owner's pages and the customer portal

Approved by the client on 2026-12-22: build both, the owner's side first.

## Why

Requests are saved, but with email off the only place to read them is Supabase. Business customers fill in an account form that leads nowhere.

## What

Owner (`/admin`, English only):
- Requests: every quote request with its photos and contact details. The owner sets a price, a date and a status (new, quoted, scheduled, done, declined).
- Businesses: account applications to approve or decline, and the approved companies.

Customer (`/account`, all three languages), second:
- Their own pickups, sites and prices. They can ask for a pickup at a saved site, with photos, and edit their contact details.
- No self sign-up. The owner approves a company, then sends it a one-time link where the customer picks a password. The same link resets a password, since email is off.

Demo: two logins, one for each side, with sample data only.

## How

- Supabase Auth holds the passwords. The server checks one with the publishable key, on a client used for nothing else.
- Our own session: a random 32-byte token in an httpOnly cookie, its hash in `app_sessions`, 30 days. Logging out deletes the row, so a stolen cookie stops working.
- All data access stays on the server with the secret key. The new tables have row-level security on, no policies and no grants, like the others.
- Every page and every action checks the session itself. Nothing relies on the layout or the proxy.
- `is_demo` is on requests, companies and users. Every query filters on the signed-in user's value, so real and demo data never mix.
- `app_users.auth_user_id` is empty until the customer picks a password. Tests use such users with a session row, so they never create a Supabase login.

## Approaches considered

- `@supabase/ssr` cookies: the usual choice, but it adds a package, puts Supabase tokens in the browser and needs token refresh in the proxy, for pages that never talk to Supabase from the browser.
- Managing requests in the Supabase dashboard: no work, but it shows raw tables and can delete anything.

## Not included

Payments, customer-to-owner chat, staff logins with limited rights.
