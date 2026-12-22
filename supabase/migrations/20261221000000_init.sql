-- Quote requests, their photos, the per-IP rate limit and the private photo bucket.
-- Row-level security is on with no policies, and anon and authenticated hold no grants:
-- only server code with the secret key (service_role) reads or writes.

create table public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  locale text not null check (locale in ('en', 'vi')),
  kind text not null check (kind in ('home', 'business', 'business_account')),
  status text not null default 'uploading' check (status in ('uploading', 'new', 'notified', 'failed')),
  submit_token_hash text not null,
  photo_slots int not null default 0,
  -- contact
  name text,
  phone text,
  email text,
  contact_pref text check (contact_pref in ('text', 'call', 'email')),
  -- job
  zip text,
  address text,
  preferred_date date,
  description text,
  -- business
  company text,
  site_count int,
  sites text,
  frequency text,
  notes text,
  -- notification
  notify_attempts int not null default 0,
  last_error text,
  notified_at timestamptz,
  ip_hash text
);

create index quote_requests_status_submitted_at_idx on public.quote_requests (status, submitted_at);
create index quote_requests_created_at_idx on public.quote_requests (created_at);

create table public.quote_photos (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quote_requests (id) on delete cascade,
  n int not null,
  path text not null,
  thumb_path text,
  width int,
  height int,
  bytes int not null,
  created_at timestamptz not null default now(),
  unique (quote_id, n)
);

create table public.rate_limits (
  ip_hash text not null,
  window_start timestamptz not null,
  count int not null,
  primary key (ip_hash, window_start)
);

alter table public.quote_requests enable row level security;
alter table public.quote_photos enable row level security;
alter table public.rate_limits enable row level security;

revoke all on table public.quote_requests, public.quote_photos, public.rate_limits from anon, authenticated;
grant select, insert, update, delete on table public.quote_requests, public.quote_photos, public.rate_limits to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quote-photos', 'quote-photos', false, 15728640, array['image/*']);

-- Counts one request start in the IP's UTC hour window. True while the count is at most p_max.
create function public.rate_limit_hit(p_ip_hash text, p_now timestamptz, p_max int)
returns boolean
language sql
security definer
set search_path = ''
as $$
  insert into public.rate_limits as r (ip_hash, window_start, count)
  values (p_ip_hash, date_trunc('hour', p_now, 'UTC'), 1)
  on conflict (ip_hash, window_start) do update set count = r.count + 1
  returning r.count <= p_max;
$$;

-- Hands out the next p_count photo numbers for a request. Past 30 it raises
-- 'photo slot limit' and the whole call, including the update, is rolled back.
create function public.reserve_photo_slots(p_id uuid, p_count int)
returns int[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_end int;
begin
  if p_count < 0 then
    raise exception 'photo count must not be negative';
  end if;
  update public.quote_requests
     set photo_slots = photo_slots + p_count
   where id = p_id
  returning photo_slots into v_end;
  if not found then
    raise exception 'quote request not found';
  end if;
  if v_end > 30 then
    raise exception 'photo slot limit';
  end if;
  return array(select generate_series(v_end - p_count, v_end - 1));
end;
$$;

-- Saves the form and the photo list and moves the request from 'uploading' to 'new'.
-- Returns false, changing nothing, when the request is not 'uploading'. p_columns is
-- keyed by column name; columns it leaves out keep their values. One statement, so the
-- row and its photos are saved together or not at all.
create function public.submit_quote(p_id uuid, p_columns jsonb, p_photos jsonb, p_now timestamptz)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with submitted as (
    update public.quote_requests as q
       set (kind, name, phone, email, contact_pref, zip, address, preferred_date,
            description, company, site_count, sites, frequency, notes)
         = (select c.kind, c.name, c.phone, c.email, c.contact_pref, c.zip, c.address, c.preferred_date,
                   c.description, c.company, c.site_count, c.sites, c.frequency, c.notes
              from jsonb_populate_record(q, p_columns) as c),
           status = 'new',
           submitted_at = p_now
     where q.id = p_id
       and q.status = 'uploading'
    returning q.id
  ), photos as (
    insert into public.quote_photos (quote_id, n, path, thumb_path, width, height, bytes)
    select s.id, p.n, p.path, p.thumb_path, p.width, p.height, p.bytes
      from submitted as s,
           jsonb_to_recordset(p_photos) as p (n int, path text, thumb_path text, width int, height int, bytes int)
  )
  select exists (select 1 from submitted);
$$;

revoke execute on function public.rate_limit_hit(text, timestamptz, int) from public, anon, authenticated;
revoke execute on function public.reserve_photo_slots(uuid, int) from public, anon, authenticated;
revoke execute on function public.submit_quote(uuid, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, timestamptz, int) to service_role;
grant execute on function public.reserve_photo_slots(uuid, int) to service_role;
grant execute on function public.submit_quote(uuid, jsonb, jsonb, timestamptz) to service_role;
