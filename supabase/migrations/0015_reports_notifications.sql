-- =====================================================================
-- Migration 0015: Notification preferences + unpaid-bill alerts (Phase 7)
-- Run FIFTEENTH, after 0014. Safe to run more than once.
--
-- 1. Your notification switches in Settings are respected by EVERY
--    alert the system creates (low stock, Loyverse sync errors, unpaid
--    bills, reminders), because one database rule checks them before an
--    alert is saved. Switching a type off stops new alerts of that type;
--    nothing already saved is deleted.
-- 2. A weekly check (Mondays 9:07 AM Manila) tells owners and managers
--    about bills that have been unpaid for more than 7 days.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Respect notification preferences
-- ---------------------------------------------------------------------
create or replace function public.notification_respects_preferences()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k text;
  prefs jsonb;
begin
  k := case new.source
         when 'low_stock'      then 'low_stock'
         when 'sync_error'     then 'sync_errors'
         when 'unpaid_expense' then 'unpaid_expenses'
         when 'reminder'       then 'reminders'
       end;
  if k is null then
    return new;               -- system / task / operations alerts are always kept
  end if;

  select s.notification_preferences into prefs
    from business_settings s
   where s.business_id = coalesce(
           new.business_id,
           (select m.business_id from business_members m
             where m.user_id = new.user_id order by m.created_at limit 1));

  if prefs is not null and (prefs ->> k) = 'false' then
    return null;              -- switched off: skip silently
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notification_preferences on public.notification_logs;
create trigger trg_notification_preferences
  before insert on public.notification_logs
  for each row execute function public.notification_respects_preferences();

-- ---------------------------------------------------------------------
-- 2. Unpaid bills older than 7 days (one alert per person per week)
-- ---------------------------------------------------------------------
create or replace function public.notify_unpaid_expenses()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  wk text := to_char(public.manila_today(), 'IYYY-"W"IW');
begin
  insert into notification_logs (user_id, business_id, source, severity, title, body, link, dedupe_key)
  select m.user_id, u.business_id, 'unpaid_expense', 'warning',
         u.cnt || ' unpaid bill' || case when u.cnt = 1 then '' else 's' end || ' older than a week',
         '₱' || to_char(u.total, 'FM999,999,999,990.00') || ' still to pay. The oldest is from ' ||
           to_char(u.oldest, 'Mon FMDD') || '.',
         '/expenses',
         'unpaid:' || u.business_id || ':' || wk
    from (select business_id, count(*) as cnt, sum(amount) as total, min(transaction_date) as oldest
            from expenses
           where payment_status = 'unpaid'
             and transaction_date <= public.manila_today() - 7
           group by business_id) u
    join business_members m on m.business_id = u.business_id and m.role in ('owner', 'manager')
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.notify_unpaid_expenses() from public, anon, authenticated;
revoke all on function public.notification_respects_preferences() from public, anon, authenticated;

-- Mondays 01:07 UTC = 09:07 Manila. Re-running replaces the job.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hwyl-unpaid-bills';
    perform cron.schedule('hwyl-unpaid-bills', '7 1 * * 1', 'select public.notify_unpaid_expenses()');
  else
    raise notice 'pg_cron is not enabled: run 0011_schedules.sql first, then this file again.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Product performance report: like sales_by_product, plus how many
--    sold lines had no cost in Loyverse (same rule as the profit engine:
--    sold for more than ₱0 with a cost of zero or blank).
-- ---------------------------------------------------------------------
create or replace function public.product_performance(p_business uuid, p_from date, p_to date)
returns table (
  item_name text, variant_name text, category_name text,
  qty_net numeric, net_sales numeric, cogs numeric, lines_sold bigint, lines_without_cost bigint
)
language sql
stable
set search_path = public
as $$
  select min(li.item_name), min(li.variant_name), coalesce(min(pc.name), 'Uncategorized'),
         coalesce(sum(li.quantity) filter (where r.receipt_type = 'SALE'), 0)
           - coalesce(sum(li.quantity) filter (where r.receipt_type = 'REFUND'), 0),
         coalesce(sum(li.gross_total - li.total_discount) filter (where r.receipt_type = 'SALE'), 0)
           - coalesce(sum(li.gross_total - li.total_discount) filter (where r.receipt_type = 'REFUND'), 0),
         coalesce(sum(li.cost_total) filter (where r.receipt_type = 'SALE'), 0)
           - coalesce(sum(li.cost_total) filter (where r.receipt_type = 'REFUND'), 0),
         count(*) filter (where r.receipt_type = 'SALE'),
         count(*) filter (where r.receipt_type = 'SALE' and li.total_money > 0 and coalesce(li.cost_total, 0) = 0)
    from sales_line_items li
    join sales_receipts r on r.id = li.receipt_id
    left join product_categories pc on pc.id = li.category_id
   where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
   group by coalesce(li.product_id::text, li.item_name || '|' || coalesce(li.variant_name, ''))
$$;
grant execute on function public.product_performance(uuid, date, date) to authenticated;
