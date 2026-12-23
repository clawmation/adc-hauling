# Launch runbook

This is the checklist for putting the ADC Hauling site live and keeping it running. It is written for the owner.

**You create every account and you keep every password.** Nobody else should hold them. Never paste a password or a key into an email, a chat, or a file in this project. Keys go into the Vercel settings screen only (step 5), and your password manager keeps the originals. The one exception is `CRON_SECRET`, which also goes into Supabase Vault when you turn on email.

Menu names below are the ones the services use today. If a screen looks different, look for the closest match, because these sites rename things from time to time.

## Email is off for now

The site can go live without email. While email is off:

- **Nobody is told when a request comes in.** Log in at `/admin` on the site every day. New requests and business applications are listed there with their photos.
- In the Supabase table, requests stay at status `new`. That column is about emails; your own status, price and date are in `job_status`, `price_cents` and `scheduled_date`.

"Turn on email later", below, has the steps for when you are ready.

## What you need before you start

- A credit card for the paid plans (Vercel Pro when you open for business, and Supabase Pro if you choose it).
- Access to the place where your domain's DNS is managed.
- The real phone number, email address and service area for the business.
- A password manager.

## 1. Buy or confirm the domain

1. Buy the domain from a registrar, or confirm you already own it.
2. Find out where its DNS is managed (usually the registrar). You will add records there in step 6, and again when you turn on email.

## 2. Confirm the Supabase project and its region

The database project already exists. You are confirming it, not creating it.

1. Sign in at supabase.com.
2. Open the project. Check that its name and region are what you expect. Pick a region near your customers. Treat the region as permanent. Moving to another region later means setting up a new project.
3. Check the plan under Organization settings, Billing.
   - **Free** works, but Supabase pauses Free projects that see little activity over a week. A paused site cannot take quote requests. The Free plan also includes 1 GB of file storage.
   - **Pro** is never paused for inactivity, and includes 100 GB of file storage. This is the better choice for a business site.

## 3. The database tables

The database tables are already created by the migrations in the project. There is nothing to run for the current version. If a developer adds a new migration later, they apply it with `npm run db:push`.

## 4. Make two secret values

Run this twice, once for each value, in a terminal. Run it each time, and never reuse a value, in this project or any other.

    openssl rand -hex 32

- The first output is `CRON_SECRET`.
- The second output is `IP_HASH_SALT`.

Keep both in your password manager.

## 5. Vercel

1. Create an account at vercel.com. The site deploys on the free Hobby plan, but Vercel allows that plan for personal, non-commercial use only. **Upgrade to Pro before you use the site for the business.**
2. Select Add New, then Project, and import the code repository. On the Hobby plan, a private repository deploys only changes made by the Vercel account's owner. On the screen that follows, leave the Environment Variables section empty, and select Deploy. That screen has no way to import without deploying, and a new project's first deploy is always a production deploy. This first deploy is expected to fail with "Launch check failed", because nothing is set up yet. That is fine: it only creates the project. You add the variables in item 4, where each one can be limited to Production.
3. Turn on Web Analytics: in the project, open Analytics and select Enable. It takes effect from the next deploy.
4. Open the project's Settings, then Environment Variables. Add each variable below. When you add one, choose which environments it applies to.

**Production only** (untick Preview and Development). These must not exist on previews, so a preview deployment cannot write to your database or, later, send email:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL. In Supabase, open the project and select Connect. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase, Settings, API Keys, the publishable key. |
| `SUPABASE_SECRET_KEY` | Supabase, Settings, API Keys, the secret key. |
| `CRON_SECRET` | From step 4. |
| `IP_HASH_SALT` | From step 4. |

Leave `NEXT_PUBLIC_SITE_URL` out: the site uses the address Vercel gives it, which is your domain once you add it (step 6). Set it only to force a different address. Leave `EMAIL_TRANSPORT` out while email is off. Leave `SUPABASE_ACCESS_TOKEN` and `SUPABASE_TEST_PROJECT` out for good: only a developer's computer uses them.

**A production build checks these variables.** It stops with "Launch check failed" when any variable in the table is missing or empty, when `NEXT_PUBLIC_SITE_URL` is set but is not an `https://` address or points at `localhost`, or when `EMAIL_TRANSPORT` is set to anything but `resend`. While email is off, the build log says so. The message names each variable and what is wrong with it, never its value. Fix the variable, then redeploy.

5. Check that system variables are on. In Settings, Environment Variables, make sure **Enable access to System Environment Variables** is ticked. The site reads `VERCEL_ENV` (Vercel sets it to `production` or `preview`), which is available at build and at run time once this is on. Both the launch check and the email setting use it.
6. Variable changes apply only to new deployments. After changing any variable, redeploy (Deployments, the menu next to the latest one, Redeploy). Once the variables above are in, redeploy: this first real deploy publishes the site.

What Vercel does with scheduled jobs: the job in `vercel.json` (clean up, once a day) runs **only on the production deployment**. It does not run on previews. Vercel sends `CRON_SECRET` with each call, and the site rejects any call without it.

### Preview deployments

Vercel makes a preview site for every code change. Because the variables above are Production only:

- The pages load and can be reviewed, in both languages.
- The forms do not work. A preview cannot save a request or upload photos. That is on purpose.

A build with all of those variables missing was checked and completes. You do not need to set anything for Preview.

## 6. Point the domain at Vercel

1. In the project, open Settings, then Domains, and add your domain.
2. Vercel shows the DNS records to create. Add them at your DNS provider. If your provider offers it, add the address with and without `www`.
3. Wait until Vercel shows the domain as valid. The security certificate is created automatically.
4. If the site was already published, redeploy once, so it starts using the new address in search results and shared links.

## 7. Fill in the business details, then deploy

1. Open `src/config/site.ts` in the repository.
2. The phone, email, service area and the items you do not take are filled in. To change the items, edit `doNotTake` (never accepted) and `askFirst` (ask before booking), with the same items in every language. Then check the Google Business Profile link. It can stay `null` until you have one.
3. Save the change to the main branch. Vercel then builds and deploys it.

A production deploy stops when a variable is wrong (step 5). If a placeholder ever returns to `site.ts`, the build log names it but the site still publishes.

## 8. Supabase settings

1. Authentication: turn off new signups. In Supabase, open the Authentication section, find the sign-in settings, and turn off **Allow new users to sign up**. You make the logins yourself (next section), so nobody should be able to sign up on their own.
2. Spend and usage: on the Pro plan, the Spend Cap is on by default. With it on, usage over the plan limit is blocked, not billed, and Supabase emails the billing address when you go over. Review Organization settings, Billing, and confirm the billing email is one you read. Look at the Usage page now and then, mostly at storage.
3. Storage: the bucket `quote-photos` is private. Leave it private. Do not make it public.

## Make your login

On your computer, in the project folder, run `npm run create-login -- owner`. It asks for an email and a password of at least 10 characters, and nothing you type for the password is shown. Then log in at `/admin`.

- Forgot the password? Run the same command with the same email and pick a new one. It logs out every browser that was signed in.
- `npm run create-login -- dev` makes two demo logins with sample data only and one made-up password, shown once: `demo-owner@adchauling.com` for `/admin` and `demo-business@adchauling.com` for `/account`. `npm run create-login -- dev-links` prints a one-time link for each instead, good for a day, so you can pick the passwords on a phone.

## 9. Test it from a phone

1. On a phone, open the live site and send a real quote request with two photos.
2. In Supabase, open Table Editor, then `quote_requests`. The new row should show status `new` and the details you typed. Its two photos should be in Storage, under `quote-photos/quotes/<id>/`.
3. Open `https://your-domain.com/_vercel/insights/script.js` (with your domain). It should show a page of JavaScript code, not a 404 page. A 404 means Web Analytics is off: turn it on (step 5, item 3), then redeploy.
4. Open the home page on a computer, view the page source (right-click, View Page Source), and search for `canonical`. The address on that line must be your real domain, `https://your-domain.com`, not `localhost` or a `vercel.app` address. If it is not, check that the domain is added (step 6) and that system variables are on (step 5, item 5), then redeploy. If it shows the wrong one of your domains, set `NEXT_PUBLIC_SITE_URL` to the right one (step 5) and redeploy.
5. You can leave the test row. It is deleted with the others after 12 months. If you delete it by hand, delete only that one request, and delete its photo folder first, then the row, as in "When a customer asks us to delete their data".

## Turn on email later

Do the steps in this order. Resend and Vercel work in a phone browser too. Failed emails are retried every 5 minutes by a timer in Supabase, so this works on any Vercel plan.

### Resend (sends the emails)

1. Create an account at resend.com.
2. Open Domains and add your domain.
3. Resend shows a list of DNS records. Copy each one exactly into your DNS provider. If your DNS provider is Cloudflare, turn off its proxy (the orange cloud) for any CNAME record Resend gives you, or the check cannot finish.
4. Select Verify DNS Records. Verification often finishes within 15 minutes. The domain status must read Verified.
5. Open API Keys, create a key, and keep it. This becomes `RESEND_API_KEY` below.
6. Decide two addresses:
   - `EMAIL_FROM`: the sender, on the verified domain. Example: `ADC Hauling <quotes@your-domain.com>`.
   - `OWNER_EMAIL`: the inbox that receives each quote request. This can be any inbox, for example your Gmail.

### Healthchecks.io (optional: tells you when a request could not be emailed)

You can skip this and add it later. Without it nothing alerts you when an email fails for good, so keep looking at `/admin`: every request is listed there, emailed or not.

1. Create an account at healthchecks.io and a new check.
2. Set the Period to 5 minutes and the Grace Time to 5 minutes. The site pings the check every 5 minutes, and the grace time allows for one late run.
3. Add an email alert under Integrations. A text message (SMS) alert is available only on paid Healthchecks plans. A second channel is worth adding, in case one email goes to spam.
4. Copy the check's ping URL. It looks like `https://hc-ping.com/` followed by a long code. Use it exactly as shown, with no trailing slash and nothing added after it. This becomes `HEARTBEAT_URL` below.

How alerts behave:

- Healthchecks.io sends an alert when the check changes state. If a second request fails while the check is already down, you do not get a second alert.
- So on any alert, look at every request with status `failed` (see "When a failure alert arrives"), not only the ids in the message.

### Switch it on

1. In Vercel, under Settings, Environment Variables, add these for **Production only**:

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | From Resend, above. |
| `EMAIL_FROM` | From Resend, above. |
| `OWNER_EMAIL` | From Resend, above. |
| `EMAIL_TRANSPORT` | `resend`, exactly, with no spaces. |
| `HEARTBEAT_URL` | From Healthchecks.io, above. Leave it out if you skipped that. |

2. Give Supabase the same secret as `CRON_SECRET` in Vercel. If you no longer have the value and Vercel will not show it, make a new one (a password manager can: 40 or more letters and digits) and replace `CRON_SECRET` in Vercel with it. In Supabase, open Integrations, then Vault, and add a secret named exactly `cron_secret` with that value.
3. In Vercel, redeploy (Deployments, the menu next to the latest one, Redeploy).
4. Wait 5 minutes. In Supabase, open the SQL Editor and run `select * from public.notify_timer_status();`. `secret_saved` should be `true`, `last_status` should be `200`, and `last_answer_at` should be later than your redeploy (if not, wait 5 more minutes). A `401` means the two secrets are different, or the site's main address is no longer `www.adchauling.com`, which the timer calls.
5. Send a test request from a phone, with your own email address. Two emails should arrive: one to `OWNER_EMAIL` with the photos, and one to the address on the form. The row's status becomes `notified`.
6. If you use Healthchecks.io, check that it shows as up. Give it 10 minutes after the deploy.

To stop the timer, delete the `cron_secret` secret in Vault.

Requests from the last 24 hours that were never emailed are sent when you switch email on. Older ones are not, so customers do not get a late confirmation for a job you already handled. They stay at status `new`.

## When a failure alert arrives

This applies once email is on. An alert means at least one request could not be emailed to you, after several tries. The customer's request is saved, so it is not lost.

1. Open Supabase, then Table Editor, then `quote_requests`.
2. Filter the table to status = `failed`. Check every row with that status, not only the ids named in the alert. A later failure does not send a new alert while the check is still down.
3. For each row, read the customer's phone or email and call them.
4. The photos are in Supabase, under Storage, in the `quote-photos` bucket, in the folder `quotes/<id>/`, where `<id>` is the row's id.
5. Photo links in the owner email expire after 30 days. After that, use Storage.

Sends that time out are retried, so you may get a duplicate email for one request. That is expected. A duplicate is better than a lost request.

## When a customer asks us to delete their data

The privacy page tells customers they can ask. Do it in this order, because the order matters: deleting a row removes its photo list but not the photo files, and the daily cleanup finds photo folders only through their rows. A folder left behind without its row stays forever.

1. Open Supabase, then Table Editor, then `quote_requests`.
2. Find every request from that customer. Filter by `phone` or by `email`. Phone numbers are saved as `+1` and 10 digits, for example `+15555550100`. Note the `id` of each row.
3. For each id, delete the photos first: open Storage, the `quote-photos` bucket, then the `quotes` folder. Select the folder with the same name as the id (`quote-photos/quotes/<id>/`) and delete it. A request without photos has no folder; skip this step for it.
4. Then delete the row in `quote_requests`. Its entries in `quote_photos` go with it.
5. Tell the customer it is done.

## How long things are kept

- Photos from a request that was started but never sent are removed within 2 days. The cleanup runs once a day and removes those older than 5 hours.
- Requests and their photos are kept for 12 months, then deleted.

## Keeping the site healthy

- If you change `CRON_SECRET` in Vercel, change `cron_secret` in Supabase (Integrations, Vault) to match, or the email retries stop.
- If you change a key, change it in the service first, then in Vercel, then redeploy.
- Rotate `CRON_SECRET` and `IP_HASH_SALT` only if you think they leaked. Use a new `openssl rand -hex 32` value each time.
