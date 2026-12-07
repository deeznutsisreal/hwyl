-- =====================================================================
-- Migration 0005: Café operations (staff, schedules, checklists, incidents)
-- Run FIFTH. Kept separate from financial records on purpose.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 18. employees
-- ---------------------------------------------------------------------
create table public.employees (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references public.businesses(id) on delete cascade,
  full_name         text not null check (length(trim(full_name)) > 0),
  nickname          text,
  position          text,                 -- barista, cashier, kitchen, server ...
  phone             text,
  email             text,
  hire_date         date,
  employment_status text not null default 'active' check (employment_status in ('active', 'inactive', 'terminated')),
  user_id           uuid references auth.users(id) on delete set null,   -- if they get their own login later
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, business_id)
);
create index idx_employees_business on public.employees(business_id, employment_status);
create trigger trg_employees_updated before update on public.employees
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 19. employee_schedules
-- ---------------------------------------------------------------------
create table public.employee_schedules (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  employee_id uuid not null,
  shift_date  date not null,
  start_time  time not null,
  end_time    time not null,
  position    text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, business_id),
  foreign key (employee_id, business_id) references public.employees(id, business_id) on delete cascade,
  foreign key (business_id) references public.businesses(id) on delete cascade,
  check (end_time <> start_time)            -- overnight shifts allowed (end < start)
);
create index idx_schedules_business_date on public.employee_schedules(business_id, shift_date);
create trigger trg_employee_schedules_updated before update on public.employee_schedules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 20. attendance_records
-- ---------------------------------------------------------------------
create table public.attendance_records (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  employee_id uuid not null,
  schedule_id uuid references public.employee_schedules(id) on delete set null,
  work_date   date not null,
  clock_in    timestamptz,
  clock_out   timestamptz,
  status      text not null default 'present' check (status in ('present', 'late', 'absent', 'on_leave', 'half_day', 'day_off')),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (employee_id, business_id) references public.employees(id, business_id) on delete cascade,
  check (clock_out is null or clock_in is null or clock_out > clock_in),
  unique (employee_id, work_date)
);
create index idx_attendance_business_date on public.attendance_records(business_id, work_date);
create trigger trg_attendance_records_updated before update on public.attendance_records
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Configurable checklists (templates) ...
-- ---------------------------------------------------------------------
create table public.checklist_templates (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.businesses(id) on delete cascade,
  name           text not null,
  checklist_type text not null check (checklist_type in ('opening', 'closing', 'cleaning', 'custom')),
  is_active      boolean not null default true,
  sort_order     integer not null default 100,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, business_id)
);
create trigger trg_checklist_templates_updated before update on public.checklist_templates
  for each row execute function public.set_updated_at();

create table public.checklist_template_items (
  id                  uuid primary key default gen_random_uuid(),
  business_id         uuid not null,
  template_id         uuid not null,
  title               text not null check (length(trim(title)) > 0),
  description         text,
  default_assignee_id uuid,
  sort_order          integer not null default 100,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (template_id, business_id) references public.checklist_templates(id, business_id) on delete cascade,
  foreign key (default_assignee_id, business_id) references public.employees(id, business_id)
);
create index idx_checklist_items_template on public.checklist_template_items(template_id);
create trigger trg_checklist_template_items_updated before update on public.checklist_template_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 21. operational_tasks: the actual tasks for a given day
-- (generated from checklist templates, or added one-off)
-- ---------------------------------------------------------------------
create table public.operational_tasks (
  id                    uuid primary key default gen_random_uuid(),
  business_id           uuid not null references public.businesses(id) on delete cascade,
  task_date             date not null,
  template_item_id      uuid references public.checklist_template_items(id) on delete set null,
  checklist_type        text not null default 'custom' check (checklist_type in ('opening', 'closing', 'cleaning', 'custom')),
  title                 text not null check (length(trim(title)) > 0),
  description           text,
  assigned_to           uuid,
  status                text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  completed_at          timestamptz,
  completed_by          uuid,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  foreign key (assigned_to, business_id)  references public.employees(id, business_id),
  foreign key (completed_by, business_id) references public.employees(id, business_id),
  check (status <> 'done' or completed_at is not null)
);
create index idx_operational_tasks_business_date on public.operational_tasks(business_id, task_date);
-- A checklist item can only be generated once per day
create unique index uq_operational_tasks_template_day on public.operational_tasks(business_id, task_date, template_item_id)
  where template_item_id is not null;
create trigger trg_operational_tasks_updated before update on public.operational_tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 22. operational_incidents
-- ---------------------------------------------------------------------
create table public.operational_incidents (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  occurred_at   timestamptz not null default now(),
  incident_type text not null default 'other' check (incident_type in ('equipment', 'safety', 'customer', 'staff', 'supply', 'utility', 'other')),
  severity      text not null default 'low' check (severity in ('low', 'medium', 'high', 'critical')),
  title         text not null check (length(trim(title)) > 0),
  description   text,
  reported_by   uuid,
  status        text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  resolved_at   timestamptz,
  resolution    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (reported_by, business_id) references public.employees(id, business_id)
);
create index idx_incidents_business_status on public.operational_incidents(business_id, status, occurred_at desc);
create trigger trg_operational_incidents_updated before update on public.operational_incidents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Maintenance records
-- ---------------------------------------------------------------------
create table public.maintenance_records (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  equipment_name   text not null,
  maintenance_type text not null default 'repair' check (maintenance_type in ('preventive', 'repair', 'inspection', 'cleaning')),
  status           text not null default 'done' check (status in ('scheduled', 'done', 'cancelled')),
  performed_on     date,
  performed_by     text,
  cost             numeric(12,2) check (cost is null or cost >= 0),
  expense_id       uuid references public.expenses(id) on delete set null,  -- the money side lives in expenses
  next_due_date    date,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index idx_maintenance_business on public.maintenance_records(business_id, performed_on desc);
create trigger trg_maintenance_records_updated before update on public.maintenance_records
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Daily operating status (open / closed / limited)
-- ---------------------------------------------------------------------
create table public.daily_operating_status (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  status_date date not null,
  status      text not null check (status in ('open', 'closed', 'limited')),
  opened_at   timestamptz,
  closed_at   timestamptz,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (business_id, status_date)
);
create trigger trg_daily_operating_status_updated before update on public.daily_operating_status
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 31. daily_notes: manager notes (business) or personal journal notes
-- ---------------------------------------------------------------------
create table public.daily_notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  scope       text not null check (scope in ('business', 'personal')),
  note_date   date not null,
  content     text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((scope = 'business') = (business_id is not null))
);
create index idx_daily_notes_lookup on public.daily_notes(user_id, scope, note_date);
create index idx_daily_notes_business on public.daily_notes(business_id, note_date) where business_id is not null;
create trigger trg_daily_notes_updated before update on public.daily_notes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security: members read; owners/managers write.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['employees', 'employee_schedules', 'attendance_records', 'checklist_templates',
                           'checklist_template_items', 'operational_tasks', 'operational_incidents',
                           'maintenance_records', 'daily_operating_status']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read" on public.%I for select using (public.is_business_member(business_id))', t);
    execute format('create policy "insert" on public.%I for insert with check (public.is_business_manager(business_id))', t);
    execute format('create policy "update" on public.%I for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id))', t);
    execute format('create policy "delete" on public.%I for delete using (public.is_business_manager(business_id))', t);
  end loop;
end $$;

alter table public.daily_notes enable row level security;
create policy "read" on public.daily_notes for select using (
  (scope = 'personal' and user_id = auth.uid())
  or (scope = 'business' and public.is_business_member(business_id))
);
create policy "insert" on public.daily_notes for insert with check (
  user_id = auth.uid()
  and (scope = 'personal' or public.is_business_member(business_id))
);
create policy "update" on public.daily_notes for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete" on public.daily_notes for delete using (user_id = auth.uid());
