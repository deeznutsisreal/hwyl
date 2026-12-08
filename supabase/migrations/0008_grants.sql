-- =====================================================================
-- Migration 0008: Table access for signed-in users
-- Run EIGHTH.
--
-- Some Supabase projects don't automatically give the website access to
-- new tables ("permission denied for table ..."). This grants signed-in
-- users basic access to the app's tables. Row Level Security (set up in
-- files 0001-0006) still decides WHICH rows each person can see or change.
-- Visitors who are not signed in (anon) get no table access at all.
-- Safe to run more than once.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

-- Signed-in users: tables and views (RLS filters the rows)
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Server-side functions (Loyverse sync, scheduled jobs) use the service role
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Not-signed-in visitors: nothing
revoke all on all tables in schema public from anon;

-- Secrets stay locked away from the website, always
revoke all on public.loyverse_credentials from anon, authenticated;

-- Functions the website may call
grant execute on function public.bootstrap_business(text) to authenticated;
grant execute on function public.is_business_member(uuid) to authenticated;
grant execute on function public.is_business_manager(uuid) to authenticated;
grant execute on function public.manila_today() to authenticated;
grant execute on function public.try_uuid(text) to authenticated;
revoke all on function public.hwyl_security_check() from public, anon, authenticated;

-- Tables added in later phases get the same treatment automatically
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
