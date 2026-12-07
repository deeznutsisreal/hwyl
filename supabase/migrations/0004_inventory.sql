-- =====================================================================
-- Migration 0004: Inventory, stock movements and recipes
-- Run FOURTH.
--
-- Stock on hand is never typed in directly. It is always the sum of
-- recorded movements (opening count, purchases, adjustments, waste...),
-- so every change has a dated, explainable history.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 14. inventory_items
-- ---------------------------------------------------------------------
create table public.inventory_items (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null references public.businesses(id) on delete cascade,
  name                text not null check (length(trim(name)) > 0),
  category            text not null default 'other'
                        check (category in ('coffee_beans', 'milk', 'syrups', 'chocolate', 'matcha', 'tea', 'fruits',
                                            'sugar', 'ice', 'cups', 'lids', 'straws', 'packaging', 'other')),
  unit                text not null,                     -- g, ml, pc ...
  minimum_stock       numeric(14,3) not null default 0 check (minimum_stock >= 0),
  maximum_stock       numeric(14,3) check (maximum_stock is null or maximum_stock >= minimum_stock),
  purchase_price      numeric(12,4) check (purchase_price is null or purchase_price >= 0),  -- default cost per unit
  supplier_id         uuid,
  expiration_date     date,
  loyverse_variant_id text,                              -- optional link to a Loyverse stock-tracked item
  is_active           boolean not null default true,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, business_id),
  foreign key (supplier_id, business_id) references public.suppliers(id, business_id)
);
create unique index uq_inventory_items_name on public.inventory_items(business_id, lower(name));
create trigger trg_inventory_items_updated before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 15. inventory_movements (append-only history)
-- quantity is signed: + adds stock, - removes stock.
-- 'count' rows record a physical count; quantity holds the difference.
-- 'sale_deduction' rows are only created if auto-deduct is switched on.
-- Theoretical usage from recipes is calculated on the fly and never
-- stored here, so it can't be mistaken for verified stock.
-- ---------------------------------------------------------------------
create table public.inventory_movements (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  item_id           uuid not null,
  movement_type     text not null check (movement_type in
                      ('opening', 'purchase', 'adjustment', 'count', 'waste', 'spoilage', 'usage', 'sale_deduction', 'return_to_supplier')),
  quantity          numeric(14,3) not null check (quantity <> 0 or movement_type = 'count'),
  unit_cost         numeric(12,4) check (unit_cost is null or unit_cost >= 0),
  total_cost        numeric(12,2) generated always as (round(abs(quantity) * unit_cost, 2)) stored,
  counted_quantity  numeric(14,3),                       -- for 'count' rows: what was physically counted
  supplier_id       uuid,
  expense_id        uuid references public.expenses(id) on delete set null,  -- link a purchase to its expense
  source_receipt_id uuid references public.sales_receipts(id) on delete set null,
  movement_date     timestamptz not null default now(),
  reference         text,
  notes             text,
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  -- No cascade: an item with history can't be deleted, only deactivated.
  foreign key (item_id, business_id) references public.inventory_items(id, business_id),
  foreign key (supplier_id, business_id) references public.suppliers(id, business_id),
  check (movement_type not in ('opening', 'purchase') or quantity > 0),
  check (movement_type not in ('waste', 'spoilage', 'usage', 'sale_deduction', 'return_to_supplier') or quantity < 0),
  check (movement_type <> 'count' or counted_quantity is not null)
);
create index idx_inventory_movements_item_date on public.inventory_movements(item_id, movement_date);
create index idx_inventory_movements_business_date on public.inventory_movements(business_id, movement_date);
create unique index uq_inventory_sale_deduction on public.inventory_movements(source_receipt_id, item_id)
  where movement_type = 'sale_deduction';

-- ---------------------------------------------------------------------
-- 16-17. product_recipes and recipe_ingredients
-- ---------------------------------------------------------------------
create table public.product_recipes (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  notes       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (product_id),
  unique (id, business_id)
);
create trigger trg_product_recipes_updated before update on public.product_recipes
  for each row execute function public.set_updated_at();

create table public.recipe_ingredients (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null,
  recipe_id         uuid not null,
  inventory_item_id uuid not null,
  quantity          numeric(12,3) not null check (quantity > 0),   -- per ONE unit sold, in the item's unit
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (recipe_id, inventory_item_id),
  foreign key (recipe_id, business_id) references public.product_recipes(id, business_id) on delete cascade,
  foreign key (inventory_item_id, business_id) references public.inventory_items(id, business_id) on delete cascade
);
create trigger trg_recipe_ingredients_updated before update on public.recipe_ingredients
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- View: current stock, status and value per item (derived, never typed)
-- ---------------------------------------------------------------------
create view public.inventory_item_status
with (security_invoker = true) as
select
  i.*,
  coalesce(m.current_stock, 0)                                   as current_stock,
  m.movement_count,
  m.last_purchase_date,
  m.last_count_date,
  case
    when coalesce(m.current_stock, 0) <= 0                 then 'out_of_stock'
    when coalesce(m.current_stock, 0) <= i.minimum_stock   then 'low'
    when i.maximum_stock is not null
     and coalesce(m.current_stock, 0) > i.maximum_stock    then 'overstocked'
    else 'ok'
  end                                                            as stock_status,
  case when i.purchase_price is null then null
       else round(greatest(coalesce(m.current_stock, 0), 0) * i.purchase_price, 2)
  end                                                            as stock_value,
  (i.expiration_date is not null and i.expiration_date <= public.manila_today() + 7) as expiring_soon
from public.inventory_items i
left join lateral (
  select
    sum(mv.quantity)                                                      as current_stock,
    count(*)                                                              as movement_count,
    max((mv.movement_date at time zone 'Asia/Manila')::date) filter (where mv.movement_type = 'purchase') as last_purchase_date,
    max((mv.movement_date at time zone 'Asia/Manila')::date) filter (where mv.movement_type = 'count')    as last_count_date
  from public.inventory_movements mv
  where mv.item_id = i.id
) m on true;

-- ---------------------------------------------------------------------
-- Row Level Security
-- Movements are append-only: corrections are made with a new
-- adjustment, never by editing or deleting history.
-- ---------------------------------------------------------------------
alter table public.inventory_items     enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.product_recipes     enable row level security;
alter table public.recipe_ingredients  enable row level security;

create policy "read"   on public.inventory_items for select using (public.is_business_member(business_id));
create policy "insert" on public.inventory_items for insert with check (public.is_business_manager(business_id));
create policy "update" on public.inventory_items for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.inventory_items for delete using (public.is_business_manager(business_id));

create policy "read"   on public.inventory_movements for select using (public.is_business_member(business_id));
create policy "insert" on public.inventory_movements for insert
  with check (public.is_business_manager(business_id) and movement_type <> 'sale_deduction');

create policy "read"   on public.product_recipes for select using (public.is_business_member(business_id));
create policy "insert" on public.product_recipes for insert with check (public.is_business_manager(business_id));
create policy "update" on public.product_recipes for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.product_recipes for delete using (public.is_business_manager(business_id));

create policy "read"   on public.recipe_ingredients for select using (public.is_business_member(business_id));
create policy "insert" on public.recipe_ingredients for insert with check (public.is_business_manager(business_id));
create policy "update" on public.recipe_ingredients for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
create policy "delete" on public.recipe_ingredients for delete using (public.is_business_manager(business_id));
