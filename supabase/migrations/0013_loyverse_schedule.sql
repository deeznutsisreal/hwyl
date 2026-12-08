-- =====================================================================
-- Migration 0013: Automatic Loyverse sync every 15 minutes (Phase 5)
-- Run THIRTEENTH, after 0012 (and after 0011, which switched on pg_cron).
--
-- Uses pg_net (built into Supabase) to call the loyverse-sync Edge
-- Function. The function's web address is saved automatically the first
-- time you connect Loyverse, so there is nothing to copy here.
-- If this fails with "extension pg_net is not available": Supabase ->
-- Database -> Extensions -> pg_net -> Enable, then run again.
-- Safe to run more than once.
-- =====================================================================

create extension if not exists pg_net;

create or replace function public.trigger_loyverse_sync()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  base text;
  secret text;
  c record;
  n integer := 0;
begin
  select value into base from app_private_config where key = 'functions_url';
  select value into secret from app_private_config where key = 'cron_secret';
  if base is null or secret is null then
    return 0;  -- Loyverse has never been connected yet
  end if;
  for c in select business_id from loyverse_connections where status = 'connected' and scheduled_sync_enabled loop
    perform net.http_post(
      url := base || '/functions/v1/loyverse-sync',
      body := jsonb_build_object('action', 'scheduled', 'business_id', c.business_id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-hwyl-cron', secret),
      timeout_milliseconds := 150000
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.trigger_loyverse_sync() from public, anon, authenticated;

select cron.schedule('hwyl-loyverse-sync', '*/15 * * * *', $$select public.trigger_loyverse_sync()$$);

-- Check: should list hwyl-loyverse-sync (plus the two jobs from 0011)
select jobname, schedule, active from cron.job where jobname like 'hwyl-%' order by jobname;
