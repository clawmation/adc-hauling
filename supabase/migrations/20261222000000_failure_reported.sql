-- When a failed request was reported to the heartbeat monitor (earlier migrations are pushed
-- and frozen). Null until the monitor accepted a report naming it, so a report lost to a
-- killed cron run or a monitor outage is sent again by the next run. The table-level grants
-- in 20261221000000_init.sql (service_role only) cover the new column.
alter table public.quote_requests add column failure_reported_at timestamptz;
