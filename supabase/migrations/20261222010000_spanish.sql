-- The site is also in Spanish. Widens the locale check (named by Postgres in the init
-- migration); every stored row already passes it.
alter table public.quote_requests
  drop constraint quote_requests_locale_check,
  add constraint quote_requests_locale_check check (locale in ('en', 'es', 'vi'));
