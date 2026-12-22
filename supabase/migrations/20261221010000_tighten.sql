-- Tightens two things from the init migration (which is pushed and frozen):
--  1. The photo bucket takes only the image types the site uploads. `image/*` also let
--     through types such as image/svg+xml, which can carry script.
--  2. Photo slots are reserved only while the request is still 'uploading', and both
--     refusals carry their own error code, so the server matches codes, not messages:
--       P0030  the request would pass 30 photo slots
--       P0031  the request is not 'uploading' any more

update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif']
 where id = 'quote-photos';

-- Hands out the next p_count photo numbers for an 'uploading' request. Any refusal
-- rolls back the whole call, including the update.
create or replace function public.reserve_photo_slots(p_id uuid, p_count int)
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
     and status = 'uploading'
  returning photo_slots into v_end;
  if not found then
    if exists (select 1 from public.quote_requests where id = p_id) then
      raise exception 'not uploading' using errcode = 'P0031';
    end if;
    raise exception 'quote request not found';
  end if;
  if v_end > 30 then
    raise exception 'photo slot limit' using errcode = 'P0030';
  end if;
  return array(select generate_series(v_end - p_count, v_end - 1));
end;
$$;

revoke execute on function public.reserve_photo_slots(uuid, int) from public, anon, authenticated;
grant execute on function public.reserve_photo_slots(uuid, int) to service_role;
