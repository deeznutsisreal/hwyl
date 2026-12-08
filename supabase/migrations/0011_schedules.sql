-- =====================================================================
-- Migration 0011: Scheduled jobs (Phase 4)
-- Run ELEVENTH, after 0010.
--
-- Uses Supabase's built-in scheduler (pg_cron) so these run on the
-- server even when nobody has the website open:
--   * 00:01 Manila time every day -> task carryover for everyone
--   * every 5 minutes             -> turn due reminders into notifications
--
-- If this file fails with "extension pg_cron is not available" or a
-- permission error, enable "Cron" first: Supabase Dashboard ->
-- Integrations (or Database -> Extensions) -> pg_cron -> Enable.
-- Then run this file again. Safe to run more than once.
-- =====================================================================

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- pg_cron uses UTC. 16:01 UTC = 00:01 in Manila (UTC+8, no daylight saving).
select cron.schedule('hwyl-task-rollover', '1 16 * * *', $$select public.run_task_rollover_all()$$);
select cron.schedule('hwyl-reminders', '*/5 * * * *', $$select public.process_due_reminders()$$);

-- Check: this should list the two jobs
select jobname, schedule, active from cron.job where jobname like 'hwyl-%' order by jobname;
