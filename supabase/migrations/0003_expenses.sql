-- =====================================================================
-- Migration 0003: Expenses, suppliers and receipt uploads
-- Run THIRD.
-- =====================================================================

-- Small helper: turn text into a uuid, or null if it isn't one
create or replace function public.try_uuid(p text)
returns uuid
language plpgsql
immutable
as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 12. expense_categories
-- pl_class decides how the category is treated in the profit report:
--   operating     -> operating expense (rent, salaries, utilities...)
--   cogs_purchase -> stock purchases (beans, milk, packaging). These are
--                    cash OUT, but in the accrual profit view COGS comes
--                    from the cost of items actually sold, so they are
--                    NOT added again as an operating expense.
--   capital       -> equipment / assets: cash out, not a monthly expense.
-- ---------------------------------------------------------------------
create table public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  pl_class    text not null default 'operating' check (pl_class in ('operating', 'cogs_purchase', 'capital')),
  is_system   boolean not null default false,
  is_active   boolean not null default true,
  sort_order  integer not null default 100,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, business_id)
);
create unique index uq_expense_categories_name on public.expense_categories(business_id, lower(name));
create trigger trg_expense_categories_updated before update on public.expense_categories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 13. suppliers (shared by expenses and inventory)
-- ---------------------------------------------------------------------
create table public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  name           text not null check (length(trim(name)) > 0),
  contact_person text,
  phone          text,
  email          text,
  address        text,
  notes          text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, business_id)
);
create unique index uq_suppliers_name on public.suppliers(business_id, lower(name));
create trigger trg_suppliers_updated before update on public.suppliers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 11. expenses
-- ---------------------------------------------------------------------
create table public.expenses (
  id                   uuid primary key default gen_random_uuid(),
  business_id          uuid not null references public.businesses(id) on delete cascade,
  name                 text not null check (length(trim(name)) > 0),
  category_id          uuid not null,
  amount               numeric(12,2) not null check (amount > 0),
  transaction_date     date not null,
  payment_method       text not null default 'cash'
                         check (payment_method in ('cash', 'gcash', 'maya', 'bank_transfer', 'credit_card', 'debit_card', 'check', 'other')),
  supplier_id          uuid,
  vendor_name          text,                 -- free text when no supplier record exists
  description          text,
  receipt_path         text,                 -- path inside the private "receipts" storage bucket
  is_recurring         boolean not null default false,
  recurrence_frequency text check (recurrence_frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  recurring_parent_id  uuid references public.expenses(id) on delete set null,
  payment_status       text not null default 'paid' check (payment_status in ('paid', 'unpaid')),
  payment_date         date,
  import_batch_id      uuid,                 -- set when imported from CSV
  created_by           uuid references auth.users(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (category_id, business_id) references public.expense_categories(id, business_id),
  foreign key (supplier_id, business_id) references public.suppliers(id, business_id),
  check (payment_status = 'unpaid' or payment_date is not null),
  check (payment_status = 'paid' or payment_date is null),
  check (is_recurring = (recurrence_frequency is not null))
);
create index idx_expenses_business_date     on public.expenses(business_id, transaction_date);
create index idx_expenses_business_paydate  on public.expenses(business_id, payment_date) where payment_status = 'paid';
create index idx_expenses_business_category on public.expenses(business_id, category_id);
create index idx_expenses_business_status   on public.expenses(business_id, payment_status);
create trigger trg_expenses_updated before update on public.expenses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.expense_categories enable row level security;
alter table public.suppliers          enable row level security;
alter table public.expenses           enable row level security;

create policy "read"   on public.expense_categories for select using (public.is_business_member(business_id));
create policy "insert" on public.expense_categories for insert with check (public.is_business_manager(business_id));
create policy "update" on public.expense_categories for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.expense_categories for delete using (public.is_business_manager(business_id) and not is_system);

create policy "read"   on public.suppliers for select using (public.is_business_member(business_id));
create policy "insert" on public.suppliers for insert with check (public.is_business_manager(business_id));
create policy "update" on public.suppliers for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.suppliers for delete using (public.is_business_manager(business_id));

create policy "read"   on public.expenses for select using (public.is_business_member(business_id));
create policy "insert" on public.expenses for insert with check (public.is_business_manager(business_id));
create policy "update" on public.expenses for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.expenses for delete using (public.is_business_manager(business_id));

-- ---------------------------------------------------------------------
-- Private storage bucket for receipt photos / PDFs.
-- Files are stored as  <business_id>/<anything>  and only members of
-- that business can see them.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;

create policy "receipts: members read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_business_member(public.try_uuid((storage.foldername(name))[1])));
create policy "receipts: managers upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
create policy "receipts: managers update" on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
create policy "receipts: managers delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_business_manager(public.try_uuid((storage.foldername(name))[1])));
