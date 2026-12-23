-- Calls the site's email retry job every 5 minutes, which Vercel's free plan can't do. The call
-- carries the site's CRON_SECRET, read each time from the Vault secret named `cron_secret`. Until
-- that secret exists the timer runs and calls nothing, so deleting it also stops the calls.
-- Additive: no table of ours changes.

create extension if not exists supabase_vault with schema vault;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- The address is the site's main one: a redirect to another host drops the Authorization header,
-- so the bare domain would answer 401. If the main address changes, schedule the job again under
-- the same name, which replaces it. The time limit is the route's own (maxDuration).
select cron.schedule(
  'notify-retry',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := 'https://www.adchauling.com/api/cron/notify',
    headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(decrypted_secret, E' \t\r\n')),
    timeout_milliseconds := 60000
  )
  from vault.decrypted_secrets
  where name = 'cron_secret'
  $$
);

-- pg_cron keeps a row for every run forever unless they are deleted.
select cron.schedule(
  'notify-retry-history',
  '30 9 * * *',
  $$ delete from cron.job_run_details where start_time < now() - interval '7 days' $$
);

-- Whether the timer is set up and what the site last answered: 200 is right, 401 means the Vault
-- secret is not the site's CRON_SECRET, or the site's main address changed. Never returns the
-- secret. Answers are kept for 6 hours. It reads the newest answer to any pg_net call, and the
-- timer is the only one making them.
create function public.notify_timer_status()
returns table (scheduled boolean, secret_saved boolean, last_answer_at timestamptz, last_status int, last_error text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from cron.job where jobname = 'notify-retry' and active),
    exists (select 1 from vault.secrets where name = 'cron_secret'),
    r.created, r.status_code, r.error_msg
  from (select 1) as one
  left join lateral (select created, status_code, error_msg from net._http_response order by created desc limit 1) as r on true
$$;
revoke execute on function public.notify_timer_status() from public, anon, authenticated;
grant execute on function public.notify_timer_status() to service_role;
