# Launch runbook

This is the checklist for putting the ADC Hauling site live and keeping it running. It is written for the owner.

**You create every account and you keep every password.** Nobody else should hold them. Never paste a password or a key into an email, a chat, or a file in this project. Keys go into the Vercel settings screen only (step 8), and your password manager keeps the originals.

Menu names below are the ones the services use today. If a screen looks different, look for the closest match, because these sites rename things from time to time.

## What you need before you start

- A credit card for the paid plans (Vercel Pro, and Supabase Pro if you choose it).
- Access to the place where your domain's DNS is managed.
- The real phone number, email address and service area for the business.
- A password manager.

## 1. Buy or confirm the domain

1. Buy the domain from a registrar, or confirm you already own it.
2. Find out where its DNS is managed (usually the registrar). You will add records there in steps 4 and 9.

## 2. Confirm the Supabase project and its region

The database project already exists. You are confirming it, not creating it.

1. Sign in at supabase.com.
2. Open the project. Check that its name and region are what you expect. Pick a region near your customers. Treat the region as permanent. Moving to another region later means setting up a new project.
3. Check the plan under Organization settings, Billing.
   - **Free** works, but Supabase pauses Free projects that see little activity over a week. A paused site cannot take quote requests. The Free plan also includes 1 GB of file storage.
   - **Pro** is never paused for inactivity, and includes 100 GB of file storage. This is the better choice for a business site.

## 3. The database tables

The database tables are already created by the migrations in the project. There is nothing to run for the current version. If a developer adds a new migration later, they apply it with `npm run db:push`.

## 4. Resend (sends the emails)

1. Create an account at resend.com.
2. Open Domains and add your domain.
3. Resend shows a list of DNS records. Copy each one exactly into your DNS provider. If your DNS provider is Cloudflare, turn off its proxy (the orange cloud) for any CNAME record Resend gives you, or the check cannot finish.
4. Select Verify DNS Records. Verification often finishes within 15 minutes. The domain status must read Verified.
5. Open API Keys, create a key, and keep it. This becomes `RESEND_API_KEY` in step 8.
6. Decide two addresses:
   - `EMAIL_FROM`: the sender, on the verified domain. Example: `ADC Hauling <quotes@your-domain.com>`.
   - `OWNER_EMAIL`: the inbox that receives each quote request. This can be any inbox, for example your Gmail.

## 5. Cloudflare Turnstile (blocks spam on the forms)

1. In the Cloudflare dashboard, open the Turnstile page and select Add widget.
2. Name it ADC Hauling. Under Hostname management, enter the site's domain.
3. Leave Widget Mode on Managed, the default: most visitors never see a box, and the few Cloudflare is unsure about get one checkbox, which the site scrolls to and asks them to tick. Create the widget.
4. Copy the site key and the secret key. The site key is `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. The secret key is `TURNSTILE_SECRET_KEY`. Store the secret key in your password manager.

## 6. Healthchecks.io (tells you when a request could not be emailed)

1. Create an account at healthchecks.io and a new check.
2. Set the Period to 5 minutes and the Grace Time to 5 minutes. The site pings the check every 5 minutes, and the grace time allows for one late run.
3. Add an email alert under Integrations. A text message (SMS) alert is available only on paid Healthchecks plans. A second channel is worth adding, in case one email goes to spam.
4. Copy the check's ping URL. It looks like `https://hc-ping.com/` followed by a long code. Use it exactly as shown, with no trailing slash and nothing added after it. This becomes `HEARTBEAT_URL` in step 8.
5. Do not leave `HEARTBEAT_URL` empty. If it is empty, the site cannot report failures, and a lost request goes unnoticed.

How alerts behave:

- Healthchecks.io sends an alert when the check changes state. If a second request fails while the check is already down, you do not get a second alert.
- So on any alert, look at every request with status `failed` (see "When a failure alert arrives"), not only the ids in the message.

## 7. Make two secret values

Run this twice, once for each value, in a terminal. Run it each time, and never reuse a value, in this project or any other.

    openssl rand -hex 32

- The first output is `CRON_SECRET`.
- The second output is `IP_HASH_SALT`.

Keep both in your password manager.

## 8. Vercel

1. Create an account at vercel.com and upgrade to the **Pro** plan. The Hobby plan runs scheduled jobs at most once a day, and this site needs one every 5 minutes to retry unsent requests.
2. Select Add New, then Project, and import the code repository. On the screen that follows, leave the Environment Variables section empty, and select Deploy. That screen has no way to import without deploying, and a new project's first deploy is always a production deploy. This first deploy is expected to fail with "Launch check failed", because nothing is set up yet. That is fine: it only creates the project. You add the variables in item 4, where each one can be limited to Production.
3. Turn on Web Analytics: in the project, open Analytics and select Enable. It takes effect from the next deploy.
4. Open the project's Settings, then Environment Variables. Add each variable below. When you add one, choose which environments it applies to.

**Production only** (untick Preview and Development). These must not exist on previews, so a preview deployment cannot write to your database or send email:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL. In Supabase, open the project and select Connect. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase, Settings, API Keys, the publishable key. |
| `SUPABASE_SECRET_KEY` | Supabase, Settings, API Keys, the secret key. |
| `EMAIL_TRANSPORT` | `resend` (required in production; the site refuses to send without it). |
| `RESEND_API_KEY` | From step 4. |
| `EMAIL_FROM` | From step 4. |
| `OWNER_EMAIL` | From step 4. |
| `TURNSTILE_SECRET_KEY` | From step 5. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | From step 5. |
| `CRON_SECRET` | From step 7. |
| `IP_HASH_SALT` | From step 7. |
| `HEARTBEAT_URL` | From step 6. |
| `NEXT_PUBLIC_SITE_URL` | The live address, for example `https://your-domain.com`, with no trailing slash. |

Leave `SUPABASE_ACCESS_TOKEN` and `SUPABASE_TEST_PROJECT` out of Vercel. Only a developer's computer uses them.

**A production build checks these variables.** It stops with "Launch check failed" when any variable in the table is missing or empty, when `NEXT_PUBLIC_SITE_URL` is not an `https://` address or points at `localhost`, when `EMAIL_TRANSPORT` is not `resend`, when either Turnstile key is one of Cloudflare's test keys, or when `EMAIL_FROM` or `OWNER_EMAIL` uses `example.com`. The message names each variable and what is wrong with it, never its value. Fix the variable, then redeploy.

5. Check that system variables are on. In Settings, Environment Variables, make sure **Enable access to System Environment Variables** is ticked. The site reads `VERCEL_ENV` (Vercel sets it to `production` or `preview`), which is available at build and at run time once this is on. Both the launch check and the email safety rule use it.
6. Variable changes apply only to new deployments. After changing any variable, redeploy (Deployments, the menu next to the latest one, Redeploy). The first real deploy comes in step 10, when the filled-in `site.ts` reaches the main branch.

What Vercel does with scheduled jobs: the two jobs in `vercel.json` (retry unsent requests every 5 minutes, clean up uploads every hour) run **only on the production deployment**. They do not run on previews. Vercel sends `CRON_SECRET` with each call, and the site rejects any call without it.

### Preview deployments

Vercel makes a preview site for every code change. Because the variables above are Production only:

- The pages load and can be reviewed, in both languages.
- The forms do not work. A preview cannot save a request, upload photos or send email. That is on purpose.

A build with all of those variables missing was checked and completes. You do not need to set anything for Preview.

## 9. Point the domain at Vercel

1. In the project, open Settings, then Domains, and add your domain.
2. Vercel shows the DNS records to create. Add them at your DNS provider. If your provider offers it, add the address with and without `www`.
3. Wait until Vercel shows the domain as valid. The security certificate is created automatically.

## 10. Fill in the business details, then deploy

1. Open `src/config/site.ts` in the repository.
2. Replace the four placeholder values: the phone (display and `tel`), the email, the service area (English and Vietnamese), and the list of items you do not take (`doNotTake`). The list replaces `null`, with the same items in both languages, for example `doNotTake: { en: ['Paint', 'Tires'], vi: ['Sơn', 'Lốp xe'] } as { en: string[]; vi: string[] } | null,`. Then check the Google Business Profile link. It can stay `null` until you have one.
3. Save the change to the main branch. Vercel then builds and deploys it.

**A production deploy stops until `site.ts` is filled in and the Production variables are right.** The build fails with the message "Launch check failed", and lists what is left: the placeholder values still in `site.ts` (including a `doNotTake` that is still `null`), and the variables to fix (step 8). This is on purpose, because a live site must not show a fake phone number or run on test settings. Preview builds and local builds are not affected.

## 11. Supabase settings

1. Authentication: turn off new signups. In Supabase, open the Authentication section, find the sign-in settings, and turn off **Allow new users to sign up**. The site has no logins.
2. Spend and usage: on the Pro plan, the Spend Cap is on by default. With it on, usage over the plan limit is blocked, not billed, and Supabase emails the billing address when you go over. Review Organization settings, Billing, and confirm the billing email is one you read. Look at the Usage page now and then, mostly at storage.
3. Storage: the bucket `quote-photos` is private. Leave it private. Do not make it public.

## 12. Test it from a phone

1. On a phone, open the live site and send a real quote request with two photos and your own email address.
2. Check that two emails arrive. The first goes to `OWNER_EMAIL`, with the photos. The second goes to the address you gave on the form.
3. In Supabase, open Table Editor, then `quote_requests`. The new row should show status `notified`, which means the emails went out. Right after sending it may show `new` for a moment.
4. In Healthchecks.io, check that the check shows as up. The site pings it every 5 minutes, so give it 10 minutes after the first deploy.
5. Open `https://your-domain.com/_vercel/insights/script.js` (with your domain). It should show a page of JavaScript code, not a 404 page. A 404 means Web Analytics is off: turn it on (step 8, item 3), then redeploy.
6. Open the home page on a computer, view the page source (right-click, View Page Source), and search for `canonical`. The address on that line must be your real domain, `https://your-domain.com`, not `localhost` or a `vercel.app` address. If it is not, correct `NEXT_PUBLIC_SITE_URL` (step 8), then redeploy.
7. You can leave the test row. It is deleted with the others after 12 months. If you delete it by hand, delete only that one request, and delete its photo folder first, then the row, as in "When a customer asks us to delete their data".

## When a failure alert arrives

An alert means at least one request could not be emailed to you, after several tries. The customer's request is saved, so it is not lost.

1. Open Supabase, then Table Editor, then `quote_requests`.
2. Filter the table to status = `failed`. Check every row with that status, not only the ids named in the alert. A later failure does not send a new alert while the check is still down.
3. For each row, read the customer's phone or email and call them.
4. The photos are in Supabase, under Storage, in the `quote-photos` bucket, in the folder `quotes/<id>/`, where `<id>` is the row's id.
5. Photo links in the owner email expire after 30 days. After that, use Storage.

Sends that time out are retried, so you may get a duplicate email for one request. That is expected. A duplicate is better than a lost request.

## When a customer asks us to delete their data

The privacy page tells customers they can ask. Do it in this order, because the order matters: deleting a row removes its photo list but not the photo files, and the hourly cleanup finds photo folders only through their rows. A folder left behind without its row stays forever.

1. Open Supabase, then Table Editor, then `quote_requests`.
2. Find every request from that customer. Filter by `phone` or by `email`. Phone numbers are saved as `+1` and 10 digits, for example `+15555550100`. Note the `id` of each row.
3. For each id, delete the photos first: open Storage, the `quote-photos` bucket, then the `quotes` folder. Select the folder with the same name as the id (`quote-photos/quotes/<id>/`) and delete it. A request without photos has no folder; skip this step for it.
4. Then delete the row in `quote_requests`. Its entries in `quote_photos` go with it.
5. Tell the customer it is done.

## How long things are kept

- Photos from a request that was started but never sent are removed within about a day. The cleanup runs every hour and removes them after 5 hours.
- Requests and their photos are kept for 12 months, then deleted.

## Keeping the site healthy

- Keep the Vercel Pro plan, or the retries stop.
- If you change a key, change it in the service first, then in Vercel, then redeploy.
- Rotate `CRON_SECRET` and `IP_HASH_SALT` only if you think they leaked. Use a new `openssl rand -hex 32` value each time.
