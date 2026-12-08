-- =====================================================================
-- Migration 0012: Sales engine (Phase 5)
-- Run TWELFTH. Safe to run more than once.
--
--  * Import functions the Loyverse sync calls. Each page of receipts is
--    saved in one transaction, keyed by Loyverse's own receipt number, so
--    running a sync again UPDATES receipts instead of duplicating them.
--    A raw copy of every receipt is kept for audit.
--  * Report functions the Sales dashboard reads. All figures are worked
--    out from the stored receipts; nothing is typed in by hand.
--
-- Definitions (same everywhere in HWYL):
--   Gross sales = sales before discounts and refunds
--   Net sales   = Gross sales - Discounts - Refunds
--   Taxes and tips are reported separately, never as café revenue.
--   Cancelled receipts are ignored.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Connection settings added for Phase 5
-- ---------------------------------------------------------------------
alter table public.loyverse_connections add column if not exists history_start_date date;
alter table public.loyverse_connections add column if not exists last_error text;
alter table public.loyverse_connections add column if not exists webhook_id text;
alter table public.loyverse_connections add column if not exists sync_started_at timestamptz;

-- Server-only settings (the scheduled job's secret and the function URL).
create table if not exists public.app_private_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_private_config enable row level security;
revoke all on public.app_private_config from anon, authenticated;
insert into public.app_private_config (key, value)
values ('cron_secret', md5(random()::text || clock_timestamp()::text) || md5(random()::text || pg_backend_pid()::text))
on conflict (key) do nothing;

-- Helpers: Loyverse money/quantity -> numeric, and Loyverse ISO time -> timestamptz
create or replace function public.lv_num(v jsonb)
returns numeric language sql immutable as $$
  select case when v is null or jsonb_typeof(v) = 'null' then null else (v #>> '{}')::numeric end
$$;
create or replace function public.lv_ts(v text)
returns timestamptz language sql immutable as $$
  select nullif(v, '')::timestamptz
$$;

-- ---------------------------------------------------------------------
-- Import: stores, payment types, categories, items, inventory, shifts
-- ---------------------------------------------------------------------
create or replace function public.ingest_loyverse_catalog(p_business uuid, p_kind text, p_rows jsonb)
returns integer
language plpgsql
as $$
declare
  r jsonb;
  v jsonb;
  n integer := 0;
  cat uuid;
begin
  for r in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if p_kind = 'stores' then
      insert into stores (business_id, loyverse_store_id, name, address)
      values (p_business, r->>'id', coalesce(nullif(r->>'name', ''), 'Store'), nullif(r->>'address', ''))
      on conflict (business_id, loyverse_store_id) do update set name = excluded.name, address = excluded.address;

    elsif p_kind = 'payment_types' then
      insert into payment_types (business_id, loyverse_payment_type_id, name, type, deleted_at)
      values (p_business, r->>'id', coalesce(nullif(r->>'name', ''), r->>'type', 'Payment'), r->>'type', lv_ts(r->>'deleted_at'))
      on conflict (business_id, loyverse_payment_type_id) do update
        set name = excluded.name, type = excluded.type, deleted_at = excluded.deleted_at;

    elsif p_kind = 'categories' then
      insert into product_categories (business_id, loyverse_category_id, name, color, deleted_at)
      values (p_business, r->>'id', coalesce(nullif(r->>'name', ''), 'Category'), r->>'color', lv_ts(r->>'deleted_at'))
      on conflict (business_id, loyverse_category_id) do update
        set name = excluded.name, color = excluded.color, deleted_at = excluded.deleted_at;

    elsif p_kind = 'items' then
      select id into cat from product_categories where business_id = p_business and loyverse_category_id = r->>'category_id';
      for v in select value from jsonb_array_elements(coalesce(r->'variants', '[]'::jsonb)) loop
        insert into products (business_id, category_id, loyverse_item_id, loyverse_variant_id, name, variant_name, sku, price, cost,
                              track_stock, is_active, deleted_at)
        values (
          p_business, cat, r->>'id', v->>'variant_id', coalesce(nullif(r->>'item_name', ''), 'Item'),
          nullif(concat_ws(' / ', nullif(v->>'option1_value', ''), nullif(v->>'option2_value', ''), nullif(v->>'option3_value', '')), ''),
          nullif(v->>'sku', ''),
          coalesce(lv_num(v->'default_price'), lv_num(v->'stores'->0->'price')),
          lv_num(v->'cost'),
          coalesce((r->>'track_stock')::boolean, false),
          (r->>'deleted_at') is null and (v->>'deleted_at') is null,
          coalesce(lv_ts(v->>'deleted_at'), lv_ts(r->>'deleted_at'))
        )
        on conflict (business_id, loyverse_variant_id) do update
          set category_id = excluded.category_id, loyverse_item_id = excluded.loyverse_item_id, name = excluded.name,
              variant_name = excluded.variant_name, sku = excluded.sku, price = excluded.price, cost = excluded.cost,
              track_stock = excluded.track_stock, is_active = excluded.is_active, deleted_at = excluded.deleted_at;
      end loop;

    elsif p_kind = 'inventory' then
      insert into loyverse_inventory_levels (business_id, store_id, product_id, loyverse_store_id, loyverse_variant_id, in_stock, loyverse_updated_at, synced_at)
      values (p_business,
              (select id from stores where business_id = p_business and loyverse_store_id = r->>'store_id'),
              (select id from products where business_id = p_business and loyverse_variant_id = r->>'variant_id'),
              r->>'store_id', r->>'variant_id', coalesce(lv_num(r->'in_stock'), 0), lv_ts(r->>'updated_at'), now())
      on conflict (business_id, loyverse_store_id, loyverse_variant_id) do update
        set in_stock = excluded.in_stock, loyverse_updated_at = excluded.loyverse_updated_at, synced_at = now(),
            store_id = excluded.store_id, product_id = excluded.product_id;

    elsif p_kind = 'shifts' then
      insert into loyverse_shifts (business_id, store_id, loyverse_shift_id, opened_at, closed_at, starting_cash, cash_payments, cash_refunds,
                                   paid_in, paid_out, expected_cash, actual_cash, gross_sales, refunds, discounts, net_sales, tip, raw, synced_at)
      values (p_business, (select id from stores where business_id = p_business and loyverse_store_id = r->>'store_id'), r->>'id',
              lv_ts(r->>'opened_at'), lv_ts(r->>'closed_at'), lv_num(r->'starting_cash'), lv_num(r->'cash_payments'), lv_num(r->'cash_refunds'),
              lv_num(r->'paid_in'), lv_num(r->'paid_out'), lv_num(r->'expected_cash'), lv_num(r->'actual_cash'), lv_num(r->'gross_sales'),
              lv_num(r->'refunds'), lv_num(r->'discounts'), lv_num(r->'net_sales'), lv_num(r->'tip'), r, now())
      on conflict (business_id, loyverse_shift_id) do update
        set closed_at = excluded.closed_at, cash_payments = excluded.cash_payments, cash_refunds = excluded.cash_refunds,
            paid_in = excluded.paid_in, paid_out = excluded.paid_out, expected_cash = excluded.expected_cash, actual_cash = excluded.actual_cash,
            gross_sales = excluded.gross_sales, refunds = excluded.refunds, discounts = excluded.discounts, net_sales = excluded.net_sales,
            tip = excluded.tip, raw = excluded.raw, synced_at = now();
    else
      raise exception 'Unknown catalog kind %', p_kind;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- Import: one page of receipts (all-or-nothing)
-- ---------------------------------------------------------------------
create or replace function public.ingest_loyverse_receipts(p_business uuid, p_receipts jsonb, p_sync_log uuid default null)
returns jsonb
language plpgsql
as $$
declare
  r jsonb;
  raw_id uuid;
  rec_id uuid;
  was_insert boolean;
  ins integer := 0;
  upd integer := 0;
  hash text;
begin
  for r in select value from jsonb_array_elements(coalesce(p_receipts, '[]'::jsonb)) loop
    -- 1. raw audit copy (a new row only when the receipt actually changed)
    hash := md5(r::text);
    insert into loyverse_raw_records (business_id, resource_type, loyverse_id, payload, payload_hash, sync_log_id)
    values (p_business, 'receipt', r->>'receipt_number', r, hash, p_sync_log)
    on conflict (business_id, resource_type, loyverse_id, payload_hash) do nothing
    returning id into raw_id;
    if raw_id is null then
      select id into raw_id from loyverse_raw_records
       where business_id = p_business and resource_type = 'receipt' and loyverse_id = r->>'receipt_number' and payload_hash = hash;
    end if;

    -- 2. the receipt itself, keyed by Loyverse's receipt number
    insert into sales_receipts (
      business_id, store_id, receipt_number, receipt_type, refund_for, receipt_date, cancelled_at,
      gross_sales, total_discount, total_tax, total_money, tip, surcharge, dining_option, source,
      employee_id, customer_id, pos_device_id, note, loyverse_created_at, loyverse_updated_at, raw_record_id, imported_at
    ) values (
      p_business,
      (select id from stores where business_id = p_business and loyverse_store_id = r->>'store_id'),
      r->>'receipt_number',
      case when upper(r->>'receipt_type') = 'REFUND' then 'REFUND' else 'SALE' end,
      nullif(r->>'refund_for', ''),
      coalesce(lv_ts(r->>'receipt_date'), lv_ts(r->>'created_at')),
      lv_ts(r->>'cancelled_at'),
      coalesce((select sum(abs(coalesce(lv_num(li->'gross_total_money'), lv_num(li->'price') * lv_num(li->'quantity'), 0)))
                  from jsonb_array_elements(coalesce(r->'line_items', '[]'::jsonb)) li), 0),
      abs(coalesce(lv_num(r->'total_discount'), 0)),
      abs(coalesce(lv_num(r->'total_tax'), 0)),
      abs(coalesce(lv_num(r->'total_money'), 0)),
      abs(coalesce(lv_num(r->'tip'), 0)),
      coalesce(lv_num(r->'surcharge'), 0),
      r->>'dining_option', r->>'source', r->>'employee_id', r->>'customer_id', r->>'pos_device_id', r->>'note',
      lv_ts(r->>'created_at'), lv_ts(r->>'updated_at'), raw_id, now()
    )
    on conflict (business_id, receipt_number) do update set
      store_id = excluded.store_id, receipt_type = excluded.receipt_type, refund_for = excluded.refund_for,
      receipt_date = excluded.receipt_date, cancelled_at = excluded.cancelled_at, gross_sales = excluded.gross_sales,
      total_discount = excluded.total_discount, total_tax = excluded.total_tax, total_money = excluded.total_money,
      tip = excluded.tip, surcharge = excluded.surcharge, dining_option = excluded.dining_option, source = excluded.source,
      employee_id = excluded.employee_id, customer_id = excluded.customer_id, pos_device_id = excluded.pos_device_id,
      note = excluded.note, loyverse_created_at = excluded.loyverse_created_at, loyverse_updated_at = excluded.loyverse_updated_at,
      raw_record_id = excluded.raw_record_id
    returning id, (xmax = 0) into rec_id, was_insert;

    if was_insert then ins := ins + 1; else upd := upd + 1; end if;

    -- 3. line items and payments are replaced as a set
    delete from sales_line_items where receipt_id = rec_id;
    delete from sales_payments where receipt_id = rec_id;

    insert into sales_line_items (receipt_id, business_id, line_index, loyverse_line_id, product_id, category_id, loyverse_item_id,
                                  loyverse_variant_id, item_name, variant_name, sku, quantity, price, gross_total, total_discount,
                                  total_money, cost, cost_total, line_note, modifiers)
    select rec_id, p_business, li.ord::int, li.v->>'id', p.id, p.category_id, li.v->>'item_id', li.v->>'variant_id',
           coalesce(nullif(li.v->>'item_name', ''), p.name, 'Item'), nullif(li.v->>'variant_name', ''), nullif(li.v->>'sku', ''),
           abs(coalesce(lv_num(li.v->'quantity'), 0)),
           abs(coalesce(lv_num(li.v->'price'), 0)),
           abs(coalesce(lv_num(li.v->'gross_total_money'), lv_num(li.v->'price') * lv_num(li.v->'quantity'), 0)),
           abs(coalesce(lv_num(li.v->'total_discount'), 0)),
           abs(coalesce(lv_num(li.v->'total_money'), 0)),
           lv_num(li.v->'cost'),
           abs(lv_num(li.v->'cost_total')),
           nullif(li.v->>'line_note', ''),
           nullif(li.v->'line_modifiers', '[]'::jsonb)
      from jsonb_array_elements(coalesce(r->'line_items', '[]'::jsonb)) with ordinality as li(v, ord)
      left join products p on p.business_id = p_business and p.loyverse_variant_id = li.v->>'variant_id';

    insert into sales_payments (receipt_id, business_id, payment_index, payment_type_id, loyverse_payment_type_id, name, type, amount, paid_at)
    select rec_id, p_business, pm.ord::int, pt.id, pm.v->>'payment_type_id',
           coalesce(nullif(pm.v->>'name', ''), pt.name, pm.v->>'type'), pm.v->>'type',
           abs(coalesce(lv_num(pm.v->'money_amount'), 0)), lv_ts(pm.v->>'paid_at')
      from jsonb_array_elements(coalesce(r->'payments', '[]'::jsonb)) with ordinality as pm(v, ord)
      left join payment_types pt on pt.business_id = p_business and pt.loyverse_payment_type_id = pm.v->>'payment_type_id';
  end loop;

  return jsonb_build_object('inserted', ins, 'updated', upd);
end;
$$;

-- ---------------------------------------------------------------------
-- Reports (read through Row Level Security: you only ever see your own)
-- ---------------------------------------------------------------------
create or replace function public.sales_summary(p_business uuid, p_from date, p_to date)
returns table (
  gross_sales numeric, discounts numeric, refunds numeric, net_sales numeric, taxes numeric, tips numeric,
  transactions bigint, refund_count bigint, avg_transaction numeric,
  cogs numeric, lines_total bigint, lines_without_cost bigint, first_receipt timestamptz, last_receipt timestamptz
)
language sql
stable
as $$
  with r as (
    select * from sales_receipts
     where business_id = p_business and business_date between p_from and p_to and cancelled_at is null
  ),
  l as (
    select li.*, r.receipt_type from sales_line_items li join r on r.id = li.receipt_id
  ),
  s as (
    select
      coalesce(sum(gross_sales) filter (where receipt_type = 'SALE'), 0) as gross,
      coalesce(sum(total_discount) filter (where receipt_type = 'SALE'), 0) as disc,
      coalesce(sum(gross_sales - total_discount) filter (where receipt_type = 'REFUND'), 0) as refunds,
      coalesce(sum(total_tax) filter (where receipt_type = 'SALE'), 0) - coalesce(sum(total_tax) filter (where receipt_type = 'REFUND'), 0) as tax,
      coalesce(sum(tip) filter (where receipt_type = 'SALE'), 0) - coalesce(sum(tip) filter (where receipt_type = 'REFUND'), 0) as tip,
      count(*) filter (where receipt_type = 'SALE') as tx,
      count(*) filter (where receipt_type = 'REFUND') as rx,
      min(receipt_date) as first_r, max(receipt_date) as last_r
    from r
  ),
  c as (
    select
      coalesce(sum(cost_total) filter (where receipt_type = 'SALE'), 0) - coalesce(sum(cost_total) filter (where receipt_type = 'REFUND'), 0) as cogs,
      count(*) filter (where receipt_type = 'SALE') as lines,
      count(*) filter (where receipt_type = 'SALE' and total_money > 0 and coalesce(cost_total, 0) = 0) as missing
    from l
  )
  select s.gross, s.disc, s.refunds, s.gross - s.disc - s.refunds, s.tax, s.tip, s.tx, s.rx,
         case when s.tx > 0 then round((s.gross - s.disc - s.refunds) / s.tx, 2) end,
         c.cogs, c.lines, c.missing, s.first_r, s.last_r
    from s, c
$$;

create or replace function public.sales_timeseries(p_business uuid, p_from date, p_to date, p_grain text default 'day')
returns table (period date, gross_sales numeric, discounts numeric, refunds numeric, net_sales numeric, transactions bigint)
language sql
stable
as $$
  with g as (
    select case when p_grain in ('day', 'week', 'month', 'year') then p_grain else 'day' end as grain
  ),
  periods as (
    select generate_series(date_trunc((select grain from g), p_from::timestamp), p_to::timestamp,
                           ('1 ' || (select grain from g))::interval)::date as period
  ),
  agg as (
    select date_trunc((select grain from g), business_date::timestamp)::date as period,
           sum(gross_sales) filter (where receipt_type = 'SALE') as gross,
           sum(total_discount) filter (where receipt_type = 'SALE') as disc,
           sum(gross_sales - total_discount) filter (where receipt_type = 'REFUND') as refunds,
           count(*) filter (where receipt_type = 'SALE') as tx
      from sales_receipts
     where business_id = p_business and business_date between p_from and p_to and cancelled_at is null
     group by 1
  )
  select p.period, coalesce(a.gross, 0), coalesce(a.disc, 0), coalesce(a.refunds, 0),
         coalesce(a.gross, 0) - coalesce(a.disc, 0) - coalesce(a.refunds, 0), coalesce(a.tx, 0)
    from periods p left join agg a using (period)
   order by p.period
$$;

create or replace function public.sales_by_product(p_business uuid, p_from date, p_to date)
returns table (
  product_key text, product_id uuid, item_name text, variant_name text, category_name text,
  qty_sold numeric, qty_refunded numeric, gross_sales numeric, discounts numeric, refunds numeric, net_sales numeric,
  cogs numeric, receipts bigint
)
language sql
stable
as $$
  select coalesce(li.product_id::text, li.item_name || '|' || coalesce(li.variant_name, '')) as product_key,
         (array_agg(li.product_id))[1],
         min(li.item_name), min(li.variant_name),
         coalesce(min(pc.name), 'Uncategorized'),
         coalesce(sum(li.quantity) filter (where r.receipt_type = 'SALE'), 0),
         coalesce(sum(li.quantity) filter (where r.receipt_type = 'REFUND'), 0),
         coalesce(sum(li.gross_total) filter (where r.receipt_type = 'SALE'), 0),
         coalesce(sum(li.total_discount) filter (where r.receipt_type = 'SALE'), 0),
         coalesce(sum(li.gross_total - li.total_discount) filter (where r.receipt_type = 'REFUND'), 0),
         coalesce(sum(li.gross_total - li.total_discount) filter (where r.receipt_type = 'SALE'), 0)
           - coalesce(sum(li.gross_total - li.total_discount) filter (where r.receipt_type = 'REFUND'), 0),
         coalesce(sum(li.cost_total) filter (where r.receipt_type = 'SALE'), 0) - coalesce(sum(li.cost_total) filter (where r.receipt_type = 'REFUND'), 0),
         count(distinct r.id) filter (where r.receipt_type = 'SALE')
    from sales_line_items li
    join sales_receipts r on r.id = li.receipt_id
    left join product_categories pc on pc.id = li.category_id
   where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
   group by 1
$$;

create or replace function public.sales_by_category(p_business uuid, p_from date, p_to date)
returns table (category_name text, qty_sold numeric, net_sales numeric)
language sql
stable
as $$
  select category_name, sum(qty_sold - qty_refunded), sum(net_sales)
    from public.sales_by_product(p_business, p_from, p_to)
   group by 1
   order by 3 desc
$$;

create or replace function public.sales_by_payment(p_business uuid, p_from date, p_to date)
returns table (payment_name text, payment_type text, amount numeric, payments bigint)
language sql
stable
as $$
  select coalesce(pt.name, p.name, p.type, 'Other'), coalesce(pt.type, p.type),
         coalesce(sum(p.amount) filter (where r.receipt_type = 'SALE'), 0) - coalesce(sum(p.amount) filter (where r.receipt_type = 'REFUND'), 0),
         count(*) filter (where r.receipt_type = 'SALE')
    from sales_payments p
    join sales_receipts r on r.id = p.receipt_id
    left join payment_types pt on pt.id = p.payment_type_id
   where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
   group by 1, 2
   order by 3 desc
$$;

create or replace function public.sales_by_hour(p_business uuid, p_from date, p_to date)
returns table (hour int, net_sales numeric, transactions bigint)
language sql
stable
as $$
  select h.hour, coalesce(a.net, 0), coalesce(a.tx, 0)
    from generate_series(0, 23) as h(hour)
    left join (
      select extract(hour from receipt_date at time zone 'Asia/Manila')::int as hour,
             sum(case when receipt_type = 'SALE' then gross_sales - total_discount else -(gross_sales - total_discount) end) as net,
             count(*) filter (where receipt_type = 'SALE') as tx
        from sales_receipts
       where business_id = p_business and business_date between p_from and p_to and cancelled_at is null
       group by 1
    ) a using (hour)
   order by 1
$$;

-- ---------------------------------------------------------------------
-- Permissions: only the server (service role) may import; members may report
-- ---------------------------------------------------------------------
revoke all on function public.ingest_loyverse_catalog(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.ingest_loyverse_receipts(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ingest_loyverse_catalog(uuid, text, jsonb) to service_role;
grant execute on function public.ingest_loyverse_receipts(uuid, jsonb, uuid) to service_role;
grant execute on function public.sales_summary(uuid, date, date) to authenticated;
grant execute on function public.sales_timeseries(uuid, date, date, text) to authenticated;
grant execute on function public.sales_by_product(uuid, date, date) to authenticated;
grant execute on function public.sales_by_category(uuid, date, date) to authenticated;
grant execute on function public.sales_by_payment(uuid, date, date) to authenticated;
grant execute on function public.sales_by_hour(uuid, date, date) to authenticated;
grant all on public.app_private_config to service_role;

-- Owners/managers may switch the automatic sync on or off from Settings.
-- Only that one column can be changed from the website; everything else
-- on the connection is written by the server.
revoke update on public.loyverse_connections from authenticated;
grant update (scheduled_sync_enabled) on public.loyverse_connections to authenticated;
drop policy if exists "managers toggle schedule" on public.loyverse_connections;
create policy "managers toggle schedule" on public.loyverse_connections for update
  using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
