-- Logins for the owner and for business customers, approved companies and their sites, and the
-- owner's price, date and status on each request. Additive: existing rows only gain columns with
-- defaults. Like the other tables, row-level security is on with no policies and anon and
-- authenticated hold no grants, so only server code with the secret key reads or writes.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  is_demo boolean not null default false,
  active boolean not null default true,
  locale text not null check (locale in ('en', 'es', 'vi')),
  name text not null,
  contact_name text,
  phone text,
  email text,
  frequency text,
  notes text,
  -- lets the tables below require that their row and its company are both demo or both real
  unique (id, is_demo)
);

create table public.company_sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  created_at timestamptz not null default now(),
  address text not null,
  -- a site a customer removed; past pickups still point at it
  active boolean not null default true,
  unique (id, company_id)
);
create index company_sites_company_id_idx on public.company_sites (company_id);

-- Who may sign in, with the email they sign in with (a company's contact email can change without
-- touching it). auth_user_id is null until the person picks a password. An owner with a company is
-- the demo login, which also sees the customer side.
create table public.app_users (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  auth_user_id uuid unique references auth.users (id) on delete cascade,
  email text check (email = lower(email)),
  role text not null check (role in ('owner', 'customer')),
  company_id uuid,
  is_demo boolean not null default false,
  check (role = 'owner' or company_id is not null),
  foreign key (company_id, is_demo) references public.companies (id, is_demo) on delete cascade
);
create unique index app_users_email_idx on public.app_users (email);
create index app_users_company_id_idx on public.app_users (company_id);

-- One row per signed-in browser. Only the token's hash is stored.
create table public.app_sessions (
  token_hash text primary key,
  user_id uuid not null references public.app_users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index app_sessions_user_id_idx on public.app_sessions (user_id);

-- One-time links to pick a password. Only the token's hash is stored.
create table public.login_links (
  token_hash text primary key,
  user_id uuid not null references public.app_users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index login_links_user_id_idx on public.login_links (user_id);

alter table public.quote_requests
  add column is_demo boolean not null default false,
  add column job_status text not null default 'new'
    check (job_status in ('new', 'quoted', 'scheduled', 'done', 'declined')),
  add column price_cents int check (price_cents >= 0),
  add column scheduled_date date,
  -- the company that asked for the pickup, or the one this account application became
  add column company_id uuid,
  add column site_id uuid,
  -- A company with requests can't be deleted, only turned off, and a site must be that company's own.
  add foreign key (company_id, is_demo) references public.companies (id, is_demo),
  add foreign key (site_id, company_id) references public.company_sites (id, company_id),
  add check (site_id is null or company_id is not null);
create index quote_requests_company_id_idx on public.quote_requests (company_id);

alter table public.companies enable row level security;
alter table public.company_sites enable row level security;
alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.login_links enable row level security;
revoke all on table public.companies, public.company_sites, public.app_users, public.app_sessions, public.login_links
  from anon, authenticated;
grant select, insert, update, delete
  on table public.companies, public.company_sites, public.app_users, public.app_sessions, public.login_links
  to service_role;

-- Turns a submitted account application into a company, with a site for each line of its
-- addresses, and returns the company's id. Null, changing nothing, when there is no such
-- application or it was already approved. The row lock makes a double click approve once.
create function public.approve_business(p_id uuid, p_demo boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.quote_requests;
  v_company uuid;
begin
  select * into v_request
    from public.quote_requests
   where id = p_id
     and is_demo = p_demo
     and kind = 'business_account'
     and status <> 'uploading'
     and company_id is null
     for update;
  if not found then
    return null;
  end if;

  insert into public.companies (is_demo, locale, name, contact_name, phone, email, frequency, notes)
  values (v_request.is_demo, v_request.locale, coalesce(nullif(trim(v_request.company), ''), nullif(trim(v_request.name), ''), 'No name'),
          v_request.name, v_request.phone, v_request.email, v_request.frequency, v_request.notes)
  returning id into v_company;

  insert into public.company_sites (company_id, address)
  select v_company, trim(line)
    from regexp_split_to_table(coalesce(v_request.sites, ''), E'[\\r\\n]+') as line
   where trim(line) <> '';

  update public.quote_requests set company_id = v_company, job_status = 'done' where id = p_id;
  return v_company;
end;
$$;
revoke execute on function public.approve_business(uuid, boolean) from public, anon, authenticated;
grant execute on function public.approve_business(uuid, boolean) to service_role;
