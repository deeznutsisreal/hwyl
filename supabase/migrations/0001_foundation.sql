-- =====================================================================
-- HWYL Life & Business Simulator
-- Migration 0001: Foundation
-- Profiles, businesses, membership, settings and security helpers.
-- Run this FIRST in the Supabase SQL Editor.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helper: keep updated_at current on every UPDATE
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Helper: "today" in the Philippines (Asia/Manila)
-- ---------------------------------------------------------------------
create or replace function public.manila_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Manila')::date
$$;

-- ---------------------------------------------------------------------
-- 1. profiles: one row per signed-in person
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  full_name    text,
  display_name text,
  avatar_url   text,
  timezone     text not null default 'Asia/Manila',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when someone signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 2. businesses: supports multiple branches later; starts with one
-- ---------------------------------------------------------------------
create table public.businesses (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  logo_url    text,
  address     text,
  currency    char(3) not null default 'PHP',
  timezone    text not null default 'Asia/Manila',
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger trg_businesses_updated before update on public.businesses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- business_members: who can see which business, and with what role
-- ---------------------------------------------------------------------
create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'owner' check (role in ('owner', 'manager', 'staff')),
  created_at  timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index idx_business_members_user on public.business_members(user_id);

-- ---------------------------------------------------------------------
-- Security helpers used by Row Level Security policies.
-- SECURITY DEFINER so policies don't recurse into business_members.
-- ---------------------------------------------------------------------
create or replace function public.is_business_member(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business_id and user_id = auth.uid()
  )
$$;

create or replace function public.is_business_manager(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business_id
      and user_id = auth.uid()
      and role in ('owner', 'manager')
  )
$$;

-- ---------------------------------------------------------------------
-- 3. business_settings: one row per business
-- ---------------------------------------------------------------------
create table public.business_settings (
  business_id              uuid primary key references public.businesses(id) on delete cascade,
  operating_hours          jsonb not null default '{
    "mon": {"open": "07:00", "close": "21:00", "closed": false},
    "tue": {"open": "07:00", "close": "21:00", "closed": false},
    "wed": {"open": "07:00", "close": "21:00", "closed": false},
    "thu": {"open": "07:00", "close": "21:00", "closed": false},
    "fri": {"open": "07:00", "close": "21:00", "closed": false},
    "sat": {"open": "07:00", "close": "21:00", "closed": false},
    "sun": {"open": "07:00", "close": "21:00", "closed": false}
  }'::jsonb,
  -- Character names/appearance, keyed by role (sales, accountant, gm, inventory, operations, assistant)
  characters               jsonb not null default '{}'::jsonb,
  notification_preferences jsonb not null default '{"low_stock": true, "unpaid_expenses": true, "sync_errors": true, "reminders": true}'::jsonb,
  inventory_units          text[] not null default array['g','kg','ml','L','pc','pack','box','bottle','can','bag'],
  -- Inventory is NEVER auto-deducted from sales unless this is switched on
  auto_deduct_inventory    boolean not null default false,
  demo_mode                boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create trigger trg_business_settings_updated before update on public.business_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.businesses        enable row level security;
alter table public.business_members  enable row level security;
alter table public.business_settings enable row level security;

create policy "profiles: read own"   on public.profiles for select using (id = auth.uid());
create policy "profiles: update own" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy "businesses: members read"    on public.businesses for select using (public.is_business_member(id));
create policy "businesses: managers update" on public.businesses for update
  using (public.is_business_manager(id)) with check (public.is_business_manager(id));
-- Businesses are created only through bootstrap_business() below.

create policy "members: read own business" on public.business_members for select
  using (public.is_business_member(business_id));

create policy "settings: members read"    on public.business_settings for select using (public.is_business_member(business_id));
create policy "settings: managers update" on public.business_settings for update
  using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));
