-- Notify state, so each email goes out at most once per request and two senders never
-- work on the same request at the same time (earlier migrations are pushed and frozen):
--   owner_notified_at     when the owner's email was accepted by the sender
--   customer_notified_at  when the customer's email was accepted by the sender
--   last_attempt_at       when the latest send attempt was claimed; the app holds a claimed
--                         request for a lease (NOTIFY_LEASE_MS) before another claim may take it
alter table public.quote_requests
  add column owner_notified_at timestamptz,
  add column customer_notified_at timestamptz,
  add column last_attempt_at timestamptz;

-- Records a failed send attempt on a 'new' request in one update: stores the error and fails
-- the request once it has used 5 attempts (MAX_NOTIFY_ATTEMPTS in quotes-repo.ts). Returns the
-- status stored, or null when no 'new' request has this id.
create function public.record_notify_failure(p_id uuid, p_error text)
returns text
language sql
security definer
set search_path = ''
as $$
  update public.quote_requests
     set last_error = p_error,
         status = case when notify_attempts >= 5 then 'failed' else status end
   where id = p_id
     and status = 'new'
  returning status;
$$;

revoke execute on function public.record_notify_failure(uuid, text) from public, anon, authenticated;
grant execute on function public.record_notify_failure(uuid, text) to service_role;
