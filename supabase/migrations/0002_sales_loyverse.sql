-- =====================================================================
-- Migration 0002: Sales and Loyverse integration
-- Run SECOND.
--
-- Sales data is written ONLY by the server-side sync (Supabase Edge
-- Function using the service role). The website can read it but can
-- never create or alter sales figures.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 4. loyverse_connections: connection status (no secrets here)
-- ---------------------------------------------------------------------
create table public.loyverse_connections (
  id                       uuid primary key default gen_random_uuid(),
  business_id              uuid not null unique references public.businesses(id) on delete cascade,
  status                   text not null default 'not_connected'
                             check (status in ('not_connected', 'connected', 'error', 'disconnected')),
  auth_type                text not null default 'personal_token' check (auth_type in ('personal_token', 'oauth')),
  merchant_name            text,
  connected_at             timestamptz,
  last_tested_at           timestamptz,
  last_test_ok             boolean,
  last_successful_sync_at  timestamptz,
  -- per-resource high-water marks, e.g. {"receipts": "2026-12-01T00:00:00Z"}
  sync_cursors             jsonb not null default '{}'::jsonb,
  scheduled_sync_enabled   boolean not null default true,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create trigger trg_loyverse_connections_updated before update on public.loyverse_connections
  for each row execute function public.set_updated_at();

-- Secrets live in a separate table that ONLY the server (service role)
-- can touch. RLS is on with no policies, and table access is revoked.
create table public.loyverse_credentials (
  business_id      uuid primary key references public.businesses(id) on delete cascade,
  access_token     text not null,
  refresh_token    text,
  token_expires_at timestamptz,
  webhook_secret   text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create trigger trg_loyverse_credentials_updated before update on public.loyverse_credentials
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 5. loyverse_sync_logs
-- ---------------------------------------------------------------------
create table public.loyverse_sync_logs (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  sync_type         text not null check (sync_type in ('manual', 'scheduled', 'webhook', 'test')),
  resource          text not null default 'all',
  status            text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  records_fetched   integer not null default 0,
  records_inserted  integer not null default 0,
  records_updated   integer not null default 0,
  error_message     text,
  details           jsonb not null default '{}'::jsonb,
  triggered_by      uuid references auth.users(id) on delete set null
);
create index idx_sync_logs_business_started on public.loyverse_sync_logs(business_id, started_at desc);

-- Raw API payloads kept for audit. A new row is stored only when the
-- payload actually changes (hash), so re-syncing never piles up copies.
create table public.loyverse_raw_records (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  resource_type text not null,
  loyverse_id   text not null,
  payload       jsonb not null,
  payload_hash  text not null,
  sync_log_id   uuid references public.loyverse_sync_logs(id) on delete set null,
  fetched_at    timestamptz not null default now(),
  unique (business_id, resource_type, loyverse_id, payload_hash)
);
create index idx_raw_records_lookup on public.loyverse_raw_records(business_id, resource_type, loyverse_id);

-- ---------------------------------------------------------------------
-- Reference data from Loyverse
-- ---------------------------------------------------------------------
create table public.stores (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  loyverse_store_id text,
  name              text not null,
  address           text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (business_id, loyverse_store_id)
);
create trigger trg_stores_updated before update on public.stores
  for each row execute function public.set_updated_at();

create table public.payment_types (
  id                       uuid primary key default gen_random_uuid(),
  business_id              uuid not null references public.businesses(id) on delete cascade,
  loyverse_payment_type_id text,
  name                     text not null,
  type                     text,          -- e.g. CASH, NONINTEGRATEDCARD, OTHER
  deleted_at               timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (business_id, loyverse_payment_type_id)
);
create trigger trg_payment_types_updated before update on public.payment_types
  for each row execute function public.set_updated_at();

-- 10. product_categories
create table public.product_categories (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses(id) on delete cascade,
  loyverse_category_id text,
  name                 text not null,
  color                text,
  deleted_at           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (business_id, loyverse_category_id)
);
create trigger trg_product_categories_updated before update on public.product_categories
  for each row execute function public.set_updated_at();

-- 9. products: one row per sellable variant (a Loyverse item with sizes = several rows)
create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  category_id         uuid references public.product_categories(id) on delete set null,
  loyverse_item_id    text,
  loyverse_variant_id text,
  name                text not null,
  variant_name        text,
  sku                 text,
  price               numeric(12,2),
  cost                numeric(12,4),
  track_stock         boolean not null default false,
  is_active           boolean not null default true,
  deleted_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (business_id, loyverse_variant_id)
);
create index idx_products_business_item on public.products(business_id, loyverse_item_id);
create index idx_products_category on public.products(category_id);
create trigger trg_products_updated before update on public.products
  for each row execute function public.set_updated_at();

-- Stock levels as reported by Loyverse (not the same as physically counted stock)
create table public.loyverse_inventory_levels (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  store_id            uuid references public.stores(id) on delete cascade,
  product_id          uuid references public.products(id) on delete cascade,
  loyverse_store_id   text not null,
  loyverse_variant_id text not null,
  in_stock            numeric(14,3) not null default 0,
  loyverse_updated_at timestamptz,
  synced_at           timestamptz not null default now(),
  unique (business_id, loyverse_store_id, loyverse_variant_id)
);

-- Cash-register shifts from Loyverse
create table public.loyverse_shifts (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  store_id          uuid references public.stores(id) on delete set null,
  loyverse_shift_id text not null,
  opened_at         timestamptz,
  closed_at         timestamptz,
  starting_cash     numeric(12,2),
  cash_payments     numeric(12,2),
  cash_refunds      numeric(12,2),
  paid_in           numeric(12,2),
  paid_out          numeric(12,2),
  expected_cash     numeric(12,2),
  actual_cash       numeric(12,2),
  gross_sales       numeric(12,2),
  refunds           numeric(12,2),
  discounts         numeric(12,2),
  net_sales         numeric(12,2),
  tip               numeric(12,2),
  raw               jsonb,
  synced_at         timestamptz not null default now(),
  unique (business_id, loyverse_shift_id)
);
create index idx_loyverse_shifts_opened on public.loyverse_shifts(business_id, opened_at);

-- ---------------------------------------------------------------------
-- 5. sales_receipts: sales AND refunds (receipt_type distinguishes them)
-- Amounts are stored as positive numbers exactly as Loyverse reports them.
-- ---------------------------------------------------------------------
create table public.sales_receipts (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid not null references public.businesses(id) on delete cascade,
  store_id              uuid references public.stores(id) on delete set null,
  receipt_number        text not null,                     -- Loyverse unique id
  receipt_type          text not null check (receipt_type in ('SALE', 'REFUND')),
  refund_for            text,                              -- receipt_number of the original sale
  receipt_date          timestamptz not null,
  business_date         date generated always as ((receipt_date at time zone 'Asia/Manila')::date) stored,
  cancelled_at          timestamptz,
  gross_sales           numeric(12,2) not null default 0,  -- before discounts
  total_discount        numeric(12,2) not null default 0,
  total_tax             numeric(12,2) not null default 0,
  total_money           numeric(12,2) not null default 0,  -- amount charged
  tip                   numeric(12,2) not null default 0,  -- NOT café revenue
  surcharge             numeric(12,2) not null default 0,
  dining_option         text,
  source                text,
  employee_id           text,
  customer_id           text,
  pos_device_id         text,
  note                  text,
  loyverse_created_at   timestamptz,
  loyverse_updated_at   timestamptz,
  raw_record_id         uuid references public.loyverse_raw_records(id) on delete set null,
  imported_at           timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (business_id, receipt_number),
  check (gross_sales >= 0 and total_discount >= 0 and total_tax >= 0 and tip >= 0)
);
create index idx_receipts_business_date on public.sales_receipts(business_id, business_date);
create index idx_receipts_business_type_date on public.sales_receipts(business_id, receipt_type, business_date);
create index idx_receipts_refund_for on public.sales_receipts(business_id, refund_for) where refund_for is not null;
create trigger trg_sales_receipts_updated before update on public.sales_receipts
  for each row execute function public.set_updated_at();

-- 6. sales_line_items: cost is captured at time of sale so history never shifts
create table public.sales_line_items (
  id                  uuid primary key default gen_random_uuid(),
  receipt_id          uuid not null references public.sales_receipts(id) on delete cascade,
  business_id         uuid not null references public.businesses(id) on delete cascade,
  line_index          integer not null,
  loyverse_line_id    text,
  product_id          uuid references public.products(id) on delete set null,
  category_id         uuid references public.product_categories(id) on delete set null,
  loyverse_item_id    text,
  loyverse_variant_id text,
  item_name           text not null,
  variant_name        text,
  sku                 text,
  quantity            numeric(12,3) not null,
  price               numeric(12,2) not null default 0,
  gross_total         numeric(12,2) not null default 0,
  total_discount      numeric(12,2) not null default 0,
  total_money         numeric(12,2) not null default 0,
  cost                numeric(12,4),                     -- unit cost at time of sale
  cost_total          numeric(12,2),                     -- null = unknown (not zero)
  line_note           text,
  modifiers           jsonb,
  unique (receipt_id, line_index)
);
create index idx_line_items_receipt on public.sales_line_items(receipt_id);
create index idx_line_items_business_product on public.sales_line_items(business_id, product_id);

-- 7. sales_payments
create table public.sales_payments (
  id                       uuid primary key default gen_random_uuid(),
  receipt_id               uuid not null references public.sales_receipts(id) on delete cascade,
  business_id              uuid not null references public.businesses(id) on delete cascade,
  payment_index            integer not null,
  payment_type_id          uuid references public.payment_types(id) on delete set null,
  loyverse_payment_type_id text,
  name                     text,
  type                     text,
  amount                   numeric(12,2) not null,
  paid_at                  timestamptz,
  unique (receipt_id, payment_index)
);
create index idx_sales_payments_receipt on public.sales_payments(receipt_id);
create index idx_sales_payments_business_type on public.sales_payments(business_id, payment_type_id);

-- 8. sales_refunds: a view over refund receipts (no duplicate storage)
create view public.sales_refunds
with (security_invoker = true) as
select
  r.id,
  r.business_id,
  r.store_id,
  r.receipt_number,
  r.refund_for        as original_receipt_number,
  o.id                as original_receipt_id,
  r.receipt_date,
  r.business_date,
  r.gross_sales,
  r.total_discount,
  r.total_tax,
  r.total_money       as refund_amount
from public.sales_receipts r
left join public.sales_receipts o
  on o.business_id = r.business_id and o.receipt_number = r.refund_for
where r.receipt_type = 'REFUND';

-- ---------------------------------------------------------------------
-- 33. sales_targets
-- ---------------------------------------------------------------------
create table public.sales_targets (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  period_type   text not null check (period_type in ('daily', 'weekly', 'monthly', 'yearly')),
  period_start  date not null,
  period_end    date not null,
  metric        text not null default 'net_sales' check (metric in ('net_sales', 'gross_sales', 'transactions')),
  target_amount numeric(14,2) not null check (target_amount >= 0),
  notes         text,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (period_end >= period_start),
  unique (business_id, period_type, period_start, metric)
);
create trigger trg_sales_targets_updated before update on public.sales_targets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security
-- Members may READ; only the server (service role) may WRITE sales data.
-- ---------------------------------------------------------------------
alter table public.loyverse_connections      enable row level security;
alter table public.loyverse_credentials      enable row level security;
alter table public.loyverse_sync_logs        enable row level security;
alter table public.loyverse_raw_records      enable row level security;
alter table public.stores                    enable row level security;
alter table public.payment_types             enable row level security;
alter table public.product_categories        enable row level security;
alter table public.products                  enable row level security;
alter table public.loyverse_inventory_levels enable row level security;
alter table public.loyverse_shifts           enable row level security;
alter table public.sales_receipts            enable row level security;
alter table public.sales_line_items          enable row level security;
alter table public.sales_payments            enable row level security;
alter table public.sales_targets             enable row level security;

-- Credentials: no policies at all, and no table privileges for app users.
revoke all on public.loyverse_credentials from anon, authenticated;

create policy "read" on public.loyverse_connections      for select using (public.is_business_member(business_id));
create policy "read" on public.loyverse_sync_logs        for select using (public.is_business_member(business_id));
create policy "read" on public.loyverse_raw_records      for select using (public.is_business_manager(business_id));
create policy "read" on public.stores                    for select using (public.is_business_member(business_id));
create policy "read" on public.payment_types             for select using (public.is_business_member(business_id));
create policy "read" on public.product_categories        for select using (public.is_business_member(business_id));
create policy "read" on public.products                  for select using (public.is_business_member(business_id));
create policy "read" on public.loyverse_inventory_levels for select using (public.is_business_member(business_id));
create policy "read" on public.loyverse_shifts           for select using (public.is_business_member(business_id));
create policy "read" on public.sales_receipts            for select using (public.is_business_member(business_id));
create policy "read" on public.sales_line_items          for select using (public.is_business_member(business_id));
create policy "read" on public.sales_payments            for select using (public.is_business_member(business_id));

create policy "read"   on public.sales_targets for select using (public.is_business_member(business_id));
create policy "insert" on public.sales_targets for insert with check (public.is_business_manager(business_id));
create policy "update" on public.sales_targets for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.sales_targets for delete using (public.is_business_manager(business_id));
