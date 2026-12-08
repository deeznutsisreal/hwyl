-- =====================================================================
-- Migration 0014: Profit engine, inventory and operations logic (Phase 6)
-- Run FOURTEENTH. Safe to run more than once.
--
-- One shared set of money calculations, used by Bea's sales calendar AND
-- Ramon's General Manager dashboard, so the numbers always agree:
--   Net sales        = gross sales - discounts - refunds        (Loyverse)
--   COGS             = cost recorded on each sold line           (Loyverse)
--   Gross profit     = net sales - COGS
--   Operating exp.   = expenses whose category type is "operating"
--   Operating profit = gross profit - operating expenses
--   Cash in          = payments received on receipts (incl. tax & tips)
--   Cash out         = expenses actually PAID in the period (by payment date)
-- Stock purchases are cash out but never added again as an expense
-- (their cost is in COGS); equipment is cash out, not a monthly expense.
-- =====================================================================

-- ---------------------------------------------------------------------
-- PROFIT ENGINE
-- ---------------------------------------------------------------------
create or replace function public.financial_summary(p_business uuid, p_from date, p_to date)
returns jsonb
language sql
stable
as $$
  with s as (select * from public.sales_summary(p_business, p_from, p_to)),
  ex as (
    select
      coalesce(sum(e.amount) filter (where c.pl_class = 'operating'), 0)     as operating,
      coalesce(sum(e.amount) filter (where c.pl_class = 'cogs_purchase'), 0) as stock_purchases,
      coalesce(sum(e.amount) filter (where c.pl_class = 'capital'), 0)       as capital,
      coalesce(sum(e.amount), 0)                                             as total,
      count(*)                                                               as n,
      coalesce(sum(e.amount) filter (where e.payment_status = 'unpaid'), 0)  as unpaid,
      count(*) filter (where e.payment_status = 'unpaid')                    as unpaid_n
    from expenses e join expense_categories c on c.id = e.category_id
    where e.business_id = p_business and e.transaction_date between p_from and p_to
  ),
  paid as (
    select
      coalesce(sum(e.amount), 0) as total,
      coalesce(sum(e.amount) filter (where c.pl_class = 'operating'), 0)     as operating,
      coalesce(sum(e.amount) filter (where c.pl_class = 'cogs_purchase'), 0) as stock_purchases,
      coalesce(sum(e.amount) filter (where c.pl_class = 'capital'), 0)       as capital
    from expenses e join expense_categories c on c.id = e.category_id
    where e.business_id = p_business and e.payment_status = 'paid' and e.payment_date between p_from and p_to
  ),
  cash_in as (
    select coalesce(sum(case when r.receipt_type = 'SALE' then p.amount else -p.amount end), 0) as amount
    from sales_payments p join sales_receipts r on r.id = p.receipt_id
    where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
  ),
  src as (
    select exists (select 1 from sales_receipts where business_id = p_business) as has_sales_history,
           coalesce((select status from loyverse_connections where business_id = p_business), 'not_connected') as loyverse_status
  ),
  calc as (
    select s.*, ex.*,
      case
        when s.transactions = 0 then 'no_sales'
        when s.lines_without_cost = 0 then 'complete'
        when s.lines_without_cost < s.lines_total then 'partial'
        else 'missing'
      end as cogs_status
    from s, ex
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'sources', jsonb_build_object('has_sales_history', src.has_sales_history, 'loyverse_status', src.loyverse_status, 'expense_count', calc.n),
    'sales', jsonb_build_object(
      'gross_sales', calc.gross_sales, 'discounts', calc.discounts, 'refunds', calc.refunds, 'net_sales', calc.net_sales,
      'taxes', calc.taxes, 'tips', calc.tips, 'transactions', calc.transactions, 'refund_count', calc.refund_count,
      'avg_transaction', calc.avg_transaction),
    'cogs', jsonb_build_object(
      'amount', case when calc.cogs_status in ('complete', 'partial') then calc.cogs end,
      'status', calc.cogs_status,
      'coverage_pct', case when calc.lines_total > 0 then round(100.0 * (calc.lines_total - calc.lines_without_cost) / calc.lines_total, 1) end),
    'expenses', jsonb_build_object(
      'operating', calc.operating, 'stock_purchases', calc.stock_purchases, 'capital', calc.capital, 'total', calc.total,
      'unpaid', calc.unpaid, 'unpaid_count', calc.unpaid_n),
    'profit', jsonb_build_object(
      'gross_profit', case when calc.cogs_status in ('complete', 'partial') then calc.net_sales - calc.cogs end,
      'operating_profit', case when calc.cogs_status in ('complete', 'partial') then calc.net_sales - calc.cogs - calc.operating end,
      'gross_margin_pct', case when calc.cogs_status in ('complete', 'partial') and calc.net_sales > 0 then round(100 * (calc.net_sales - calc.cogs) / calc.net_sales, 1) end,
      'operating_margin_pct', case when calc.cogs_status in ('complete', 'partial') and calc.net_sales > 0 then round(100 * (calc.net_sales - calc.cogs - calc.operating) / calc.net_sales, 1) end,
      'estimated', calc.cogs_status = 'partial'),
    'cash', jsonb_build_object(
      'cash_in', cash_in.amount, 'tips_included', calc.tips, 'cash_out', paid.total,
      'out_operating', paid.operating, 'out_stock', paid.stock_purchases, 'out_capital', paid.capital,
      'net_cash_flow', cash_in.amount - paid.total)
  )
  from calc, src, paid, cash_in
$$;

create or replace function public.financial_timeseries(p_business uuid, p_from date, p_to date, p_grain text default 'month')
returns table (
  period date, net_sales numeric, cogs numeric, cogs_lines bigint, cogs_missing_lines bigint, transactions bigint,
  operating_expenses numeric, stock_purchases numeric, capital numeric,
  gross_profit numeric, operating_profit numeric, cash_in numeric, cash_out numeric
)
language sql
stable
as $$
  with g as (select case when p_grain in ('day', 'week', 'month', 'year') then p_grain else 'month' end as grain),
  periods as (
    select generate_series(date_trunc((select grain from g), p_from::timestamp), p_to::timestamp, ('1 ' || (select grain from g))::interval)::date as period
  ),
  r as (
    select date_trunc((select grain from g), r.business_date::timestamp)::date as period, r.*
    from sales_receipts r where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
  ),
  sales as (
    select period,
           sum(case when receipt_type = 'SALE' then gross_sales - total_discount else -(gross_sales - total_discount) end) as net,
           count(*) filter (where receipt_type = 'SALE') as tx
    from r group by 1
  ),
  lines as (
    select r.period,
           sum(case when r.receipt_type = 'SALE' then coalesce(li.cost_total, 0) else -coalesce(li.cost_total, 0) end) as cogs,
           count(*) filter (where r.receipt_type = 'SALE') as n,
           count(*) filter (where r.receipt_type = 'SALE' and li.total_money > 0 and coalesce(li.cost_total, 0) = 0) as missing
    from r join sales_line_items li on li.receipt_id = r.id group by 1
  ),
  cin as (
    select r.period, sum(case when r.receipt_type = 'SALE' then p.amount else -p.amount end) as amt
    from r join sales_payments p on p.receipt_id = r.id group by 1
  ),
  ex as (
    select date_trunc((select grain from g), e.transaction_date::timestamp)::date as period,
           sum(e.amount) filter (where c.pl_class = 'operating') as op,
           sum(e.amount) filter (where c.pl_class = 'cogs_purchase') as stock,
           sum(e.amount) filter (where c.pl_class = 'capital') as cap
    from expenses e join expense_categories c on c.id = e.category_id
    where e.business_id = p_business and e.transaction_date between p_from and p_to group by 1
  ),
  cout as (
    select date_trunc((select grain from g), e.payment_date::timestamp)::date as period, sum(e.amount) as amt
    from expenses e where e.business_id = p_business and e.payment_status = 'paid' and e.payment_date between p_from and p_to group by 1
  )
  select p.period,
         coalesce(s.net, 0), coalesce(l.cogs, 0), coalesce(l.n, 0), coalesce(l.missing, 0), coalesce(s.tx, 0),
         coalesce(ex.op, 0), coalesce(ex.stock, 0), coalesce(ex.cap, 0),
         case when coalesce(l.n, 0) > 0 and l.missing < l.n then coalesce(s.net, 0) - l.cogs end,
         case when coalesce(l.n, 0) > 0 and l.missing < l.n then coalesce(s.net, 0) - l.cogs - coalesce(ex.op, 0) end,
         coalesce(cin.amt, 0), coalesce(cout.amt, 0)
  from periods p
  left join sales s using (period) left join lines l using (period) left join cin using (period)
  left join ex using (period) left join cout using (period)
  order by p.period
$$;

-- One row per day: what the sales calendar paints
create or replace function public.daily_overview(p_business uuid, p_from date, p_to date)
returns table (day date, net_sales numeric, gross_sales numeric, transactions bigint, refunds numeric, expenses numeric, operating_expenses numeric)
language sql
stable
as $$
  select d::date,
         coalesce(s.net, 0), coalesce(s.gross, 0), coalesce(s.tx, 0), coalesce(s.refunds, 0), coalesce(e.total, 0), coalesce(e.op, 0)
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  left join (
    select business_date,
           sum(case when receipt_type = 'SALE' then gross_sales - total_discount else -(gross_sales - total_discount) end) as net,
           sum(gross_sales) filter (where receipt_type = 'SALE') as gross,
           count(*) filter (where receipt_type = 'SALE') as tx,
           sum(gross_sales - total_discount) filter (where receipt_type = 'REFUND') as refunds
    from sales_receipts where business_id = p_business and business_date between p_from and p_to and cancelled_at is null
    group by 1
  ) s on s.business_date = d::date
  left join (
    select e.transaction_date, sum(e.amount) as total, sum(e.amount) filter (where c.pl_class = 'operating') as op
    from expenses e join expense_categories c on c.id = e.category_id
    where e.business_id = p_business and e.transaction_date between p_from and p_to group by 1
  ) e on e.transaction_date = d::date
  order by 1
$$;

-- ---------------------------------------------------------------------
-- INVENTORY
-- ---------------------------------------------------------------------
alter table public.business_settings add column if not exists auto_deduct_since timestamptz;

-- Low-stock alert to owners/managers, at most once per item per day
create or replace function public.inventory_low_stock_alert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  it record;
  stock numeric;
begin
  select * into it from inventory_items where id = new.item_id;
  if not found or not it.is_active or it.minimum_stock <= 0 then return new; end if;
  select coalesce(sum(quantity), 0) into stock from inventory_movements where item_id = new.item_id;
  if stock <= it.minimum_stock then
    insert into notification_logs (user_id, business_id, source, severity, title, body, link, related_id, dedupe_key)
    select m.user_id, it.business_id, 'low_stock', case when stock <= 0 then 'critical' else 'warning' end,
           case when stock <= 0 then it.name || ' is out of stock' else it.name || ' is running low' end,
           'On hand: ' || trim(to_char(stock, 'FM999G999G990D###')) || ' ' || it.unit || ' (minimum ' || trim(to_char(it.minimum_stock, 'FM999G999G990D###')) || ' ' || it.unit || ')',
           '/inventory', it.id, 'low-stock:' || it.id || ':' || public.manila_today()
      from business_members m where m.business_id = it.business_id and m.role in ('owner', 'manager')
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_inventory_low_stock on public.inventory_movements;
create trigger trg_inventory_low_stock after insert on public.inventory_movements
  for each row execute function public.inventory_low_stock_alert();

-- Record a physical count: stores the difference as a 'count' movement
create or replace function public.record_stock_count(p_item uuid, p_counted numeric, p_note text default null, p_when timestamptz default now())
returns public.inventory_movements
language plpgsql
as $$
declare
  it public.inventory_items;
  cur numeric;
  m public.inventory_movements;
begin
  if p_counted is null or p_counted < 0 then raise exception 'Counted quantity must be 0 or more.'; end if;
  select * into it from public.inventory_items where id = p_item;
  if not found then raise exception 'Item not found.'; end if;
  select coalesce(sum(quantity), 0) into cur from public.inventory_movements where item_id = p_item;
  insert into public.inventory_movements (business_id, item_id, movement_type, quantity, counted_quantity, unit_cost, movement_date, notes, created_by)
  values (it.business_id, p_item, 'count', p_counted - cur, p_counted, it.purchase_price, p_when, p_note, auth.uid())
  returning * into m;
  return m;
end;
$$;

-- Record a stock purchase, optionally also as an expense (both or neither)
create or replace function public.record_inventory_purchase(
  p_item uuid, p_quantity numeric, p_unit_cost numeric, p_date date,
  p_supplier uuid default null, p_note text default null,
  p_create_expense boolean default false, p_expense_category uuid default null,
  p_payment_method text default 'cash', p_paid boolean default true
)
returns uuid
language plpgsql
as $$
declare
  it public.inventory_items;
  exp_id uuid;
  mv_id uuid;
  total numeric;
begin
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be more than 0.'; end if;
  if p_unit_cost is not null and p_unit_cost < 0 then raise exception 'Cost cannot be negative.'; end if;
  select * into it from public.inventory_items where id = p_item;
  if not found then raise exception 'Item not found.'; end if;
  total := round(p_quantity * coalesce(p_unit_cost, 0), 2);

  if p_create_expense then
    if p_expense_category is null then raise exception 'Choose an expense category.'; end if;
    if total <= 0 then raise exception 'Enter a cost to record this purchase as an expense.'; end if;
    insert into public.expenses (business_id, name, category_id, amount, transaction_date, payment_method, supplier_id,
                                 description, payment_status, payment_date, created_by)
    values (it.business_id, it.name || ' ×' || trim(to_char(p_quantity, 'FM999G999G990D###')) || ' ' || it.unit,
            p_expense_category, total, p_date, coalesce(p_payment_method, 'cash'), p_supplier,
            coalesce(p_note, 'Stock purchase recorded by the Inventory Manager'),
            case when p_paid then 'paid' else 'unpaid' end, case when p_paid then p_date end, auth.uid())
    returning id into exp_id;
  end if;

  insert into public.inventory_movements (business_id, item_id, movement_type, quantity, unit_cost, supplier_id, expense_id,
                                          movement_date, notes, created_by)
  values (it.business_id, p_item, 'purchase', p_quantity, p_unit_cost, p_supplier, exp_id,
          (p_date::timestamp + time '12:00') at time zone 'Asia/Manila', p_note, auth.uid())
  returning id into mv_id;

  -- keep the item's default cost and supplier up to date
  update public.inventory_items
     set purchase_price = coalesce(p_unit_cost, purchase_price), supplier_id = coalesce(p_supplier, supplier_id)
   where id = p_item;
  return mv_id;
end;
$$;

-- Theoretical usage: what the recipes say sales should have used.
-- Shown NEXT TO recorded stock, never instead of it.
create or replace function public.theoretical_usage(p_business uuid, p_from date, p_to date)
returns table (item_id uuid, item_name text, unit text, theoretical_qty numeric, products_counted bigint,
               purchased_qty numeric, recorded_out_qty numeric, current_stock numeric)
language sql
stable
as $$
  with use as (
    select ri.inventory_item_id as item_id,
           sum(case when r.receipt_type = 'SALE' then li.quantity else -li.quantity end * ri.quantity) as qty,
           count(distinct li.product_id) as products
      from sales_line_items li
      join sales_receipts r on r.id = li.receipt_id
      join product_recipes pr on pr.product_id = li.product_id and pr.is_active
      join recipe_ingredients ri on ri.recipe_id = pr.id
     where r.business_id = p_business and r.business_date between p_from and p_to and r.cancelled_at is null
     group by 1
  ),
  mv as (
    select m.item_id,
           sum(m.quantity) filter (where m.movement_type = 'purchase') as bought,
           -sum(m.quantity) filter (where m.movement_type in ('usage', 'waste', 'spoilage', 'sale_deduction')) as used
      from inventory_movements m
     where m.business_id = p_business and (m.movement_date at time zone 'Asia/Manila')::date between p_from and p_to
     group by 1
  )
  select i.id, i.name, i.unit, coalesce(u.qty, 0), coalesce(u.products, 0), coalesce(mv.bought, 0), coalesce(mv.used, 0),
         coalesce((select sum(quantity) from inventory_movements x where x.item_id = i.id), 0)
    from inventory_items i
    left join use u on u.item_id = i.id
    left join mv on mv.item_id = i.id
   where i.business_id = p_business and (u.qty is not null or i.is_active)
   order by coalesce(u.qty, 0) desc, i.name
$$;

-- Optional automatic deduction (only when switched on in Inventory settings).
-- Re-syncing a receipt replaces its deductions, so nothing is counted twice.
create or replace function public.inventory_auto_deduct_line()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  st record;
  rc record;
begin
  select auto_deduct_inventory, auto_deduct_since into st from business_settings where business_id = new.business_id;
  if not coalesce(st.auto_deduct_inventory, false) or new.product_id is null then return new; end if;
  select receipt_type, receipt_date, cancelled_at into rc from sales_receipts where id = new.receipt_id;
  if rc.receipt_type <> 'SALE' or rc.cancelled_at is not null or rc.receipt_date < coalesce(st.auto_deduct_since, rc.receipt_date) then
    return new;
  end if;
  insert into inventory_movements (business_id, item_id, movement_type, quantity, source_receipt_id, movement_date, notes)
  select new.business_id, ri.inventory_item_id, 'sale_deduction', -(new.quantity * ri.quantity), new.receipt_id, rc.receipt_date,
         'Automatic deduction from Loyverse sale'
    from product_recipes pr join recipe_ingredients ri on ri.recipe_id = pr.id
   where pr.product_id = new.product_id and pr.is_active and new.quantity > 0
  on conflict (source_receipt_id, item_id) where movement_type = 'sale_deduction'
  do update set quantity = inventory_movements.quantity + excluded.quantity;
  return new;
end;
$$;

create or replace function public.inventory_auto_deduct_clear()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from inventory_movements where source_receipt_id = old.receipt_id and movement_type = 'sale_deduction';
  return old;
end;
$$;

drop trigger if exists trg_auto_deduct_line on public.sales_line_items;
create trigger trg_auto_deduct_line after insert on public.sales_line_items
  for each row execute function public.inventory_auto_deduct_line();
drop trigger if exists trg_auto_deduct_clear on public.sales_line_items;
create trigger trg_auto_deduct_clear after delete on public.sales_line_items
  for each row execute function public.inventory_auto_deduct_clear();

-- Remember when auto-deduct was switched on, so older sales are never deducted
create or replace function public.settings_auto_deduct_since()
returns trigger
language plpgsql
as $$
begin
  if new.auto_deduct_inventory and not coalesce(old.auto_deduct_inventory, false) then
    new.auto_deduct_since := now();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_settings_auto_deduct_since on public.business_settings;
create trigger trg_settings_auto_deduct_since before update on public.business_settings
  for each row execute function public.settings_auto_deduct_since();

-- ---------------------------------------------------------------------
-- OPERATIONS
-- ---------------------------------------------------------------------
-- Create a day's checklist tasks from the active templates (never twice)
create or replace function public.ensure_operational_tasks(p_business uuid, p_date date default public.manila_today())
returns integer
language plpgsql
as $$
declare n integer;
begin
  insert into public.operational_tasks (business_id, task_date, template_item_id, checklist_type, title, description, assigned_to)
  select p_business, p_date, i.id, t.checklist_type, i.title, i.description, i.default_assignee_id
    from public.checklist_template_items i
    join public.checklist_templates t on t.id = i.template_id
   where t.business_id = p_business and t.is_active and i.is_active
  on conflict (business_id, task_date, template_item_id) where template_item_id is not null do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.operations_daily_summary(p_business uuid, p_date date)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'date', p_date,
    'status', (select status from daily_operating_status where business_id = p_business and status_date = p_date),
    'tasks', (select jsonb_build_object(
                'total', coalesce(sum(tot), 0), 'done', coalesce(sum(dn), 0), 'skipped', coalesce(sum(sk), 0),
                'by_type', coalesce(jsonb_object_agg(t, jsonb_build_object('total', tot, 'done', dn)), '{}'::jsonb))
              from (select checklist_type as t, count(*) as tot, count(*) filter (where status = 'done') as dn,
                           count(*) filter (where status = 'skipped') as sk
                      from operational_tasks where business_id = p_business and task_date = p_date group by 1) x),
    'staff', jsonb_build_object(
      'scheduled', (select count(distinct employee_id) from employee_schedules where business_id = p_business and shift_date = p_date),
      'present', (select count(*) from attendance_records where business_id = p_business and work_date = p_date and status in ('present', 'late', 'half_day')),
      'late', (select count(*) from attendance_records where business_id = p_business and work_date = p_date and status = 'late'),
      'absent', (select count(*) from attendance_records where business_id = p_business and work_date = p_date and status = 'absent'),
      'on_leave', (select count(*) from attendance_records where business_id = p_business and work_date = p_date and status in ('on_leave', 'day_off'))),
    'incidents', jsonb_build_object(
      'open', (select count(*) from operational_incidents where business_id = p_business and status <> 'resolved'),
      'today', (select count(*) from operational_incidents where business_id = p_business and (occurred_at at time zone 'Asia/Manila')::date = p_date)),
    'maintenance_due', (select count(*) from maintenance_records where business_id = p_business and status = 'scheduled' and coalesce(next_due_date, performed_on) <= p_date + 7),
    'has_note', exists (select 1 from daily_notes where business_id = p_business and scope = 'business' and note_date = p_date)
  )
$$;

-- ---------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------
grant execute on function public.financial_summary(uuid, date, date) to authenticated;
grant execute on function public.financial_timeseries(uuid, date, date, text) to authenticated;
grant execute on function public.daily_overview(uuid, date, date) to authenticated;
grant execute on function public.record_stock_count(uuid, numeric, text, timestamptz) to authenticated;
grant execute on function public.record_inventory_purchase(uuid, numeric, numeric, date, uuid, text, boolean, uuid, text, boolean) to authenticated;
grant execute on function public.theoretical_usage(uuid, date, date) to authenticated;
grant execute on function public.ensure_operational_tasks(uuid, date) to authenticated;
grant execute on function public.operations_daily_summary(uuid, date) to authenticated;
