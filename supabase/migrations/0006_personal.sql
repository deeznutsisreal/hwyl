-- =====================================================================
-- Migration 0006: Personal Assistant
-- Tasks, carryover history, goals, reminders, habits, notifications.
-- Run SIXTH. Everything here is private to the signed-in person.
--
-- HOW TASK CARRYOVER WORKS
--   personal_tasks   = the task itself ("Exercise", repeats daily)
--   task_occurrences = one row per scheduled date of that task.
--                      Unique on (task, original_due_date), so the same
--                      day can never be created twice.
--   Carrying over moves the SAME row forward (active_date changes,
--   original_due_date never does) - it never copies it. That is what
--   makes duplicate carryover tasks impossible.
--   task_history     = permanent log of every event (created, carried
--                      over, completed, cancelled...). Never deleted by
--                      the daily rollover.
-- =====================================================================

-- Personal rollover preferences
alter table public.profiles
  add column one_off_missed_behavior   text not null default 'carry_over'
    check (one_off_missed_behavior in ('carry_over', 'mark_missed')),
  add column recurring_missed_behavior text not null default 'mark_missed'
    check (recurring_missed_behavior in ('carry_over', 'mark_missed')),
  add column rollover_enabled          boolean not null default true,
  add column last_rollover_date        date;

-- ---------------------------------------------------------------------
-- 23. personal_tasks
-- ---------------------------------------------------------------------
create table public.personal_tasks (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users(id) on delete cascade,
  title                   text not null check (length(trim(title)) > 0),
  description             text,
  category                text not null default 'personal',   -- health, spiritual, family, business, personal ...
  priority                text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  due_date                date,                                -- one-off tasks
  recurrence_type         text not null default 'none'
                            check (recurrence_type in ('none', 'daily', 'weekdays', 'weekly', 'monthly', 'interval')),
  recurrence_days         smallint[],                          -- weekly: 0=Sun ... 6=Sat
  recurrence_day_of_month smallint check (recurrence_day_of_month between 1 and 31),
  recurrence_interval     integer check (recurrence_interval is null or recurrence_interval between 1 and 365),
  recurrence_start        date,
  recurrence_end          date,
  carryover_behavior      text check (carryover_behavior in ('carry_over', 'mark_missed')),  -- null = use my default
  is_active               boolean not null default true,
  cancelled_at            timestamptz,
  created_at              timestamptz not null default now(),   -- original creation date
  updated_at              timestamptz not null default now(),
  unique (id, user_id),
  check (recurrence_type <> 'none' or due_date is not null),
  check (recurrence_type = 'none' or recurrence_start is not null),
  check (recurrence_type <> 'weekly' or coalesce(array_length(recurrence_days, 1), 0) > 0),
  check (recurrence_type <> 'monthly' or recurrence_day_of_month is not null),
  check (recurrence_type <> 'interval' or recurrence_interval is not null),
  check (recurrence_end is null or recurrence_start is null or recurrence_end >= recurrence_start)
);
create index idx_personal_tasks_user on public.personal_tasks(user_id, is_active);
create trigger trg_personal_tasks_updated before update on public.personal_tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 24. task_occurrences
-- ---------------------------------------------------------------------
create table public.task_occurrences (
  id                   uuid primary key default gen_random_uuid(),
  task_id              uuid not null,
  user_id              uuid not null,
  original_due_date    date not null,           -- never changes
  active_date          date not null,           -- the day it currently appears on
  status               text not null default 'pending' check (status in ('pending', 'completed', 'cancelled', 'missed')),
  carryover_count      integer not null default 0 check (carryover_count >= 0),
  last_carried_over_at timestamptz,
  completed_at         timestamptz,
  completed_on         date,                    -- Manila date it was completed
  cancelled_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (task_id, user_id) references public.personal_tasks(id, user_id) on delete cascade,
  unique (task_id, original_due_date),          -- <-- no duplicates, ever
  check (active_date >= original_due_date),
  check ((status = 'completed') = (completed_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null))
);
create index idx_occurrences_user_active on public.task_occurrences(user_id, status, active_date);
create index idx_occurrences_user_completed on public.task_occurrences(user_id, completed_on) where status = 'completed';
create trigger trg_task_occurrences_updated before update on public.task_occurrences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 25. task_history (append-only log)
-- ---------------------------------------------------------------------
create table public.task_history (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  task_id       uuid not null,
  occurrence_id uuid references public.task_occurrences(id) on delete set null,
  event         text not null check (event in ('created', 'completed', 'reopened', 'carried_over', 'missed', 'cancelled', 'edited')),
  from_date     date,
  to_date       date,
  event_at      timestamptz not null default now(),
  details       jsonb not null default '{}'::jsonb,
  foreign key (task_id, user_id) references public.personal_tasks(id, user_id) on delete cascade
);
create index idx_task_history_user_time on public.task_history(user_id, event_at desc);
create index idx_task_history_occurrence on public.task_history(occurrence_id);

-- ---------------------------------------------------------------------
-- 26. personal_goals
-- progress_mode decides how % is worked out:
--   milestones -> share of milestones checked off
--   value      -> current_value / target_value (e.g. save ₱100,000)
--   manual     -> you set the % yourself
-- ---------------------------------------------------------------------
create table public.personal_goals (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  title           text not null check (length(trim(title)) > 0),
  description     text,
  category        text not null default 'personal_development'
                    check (category in ('health_fitness', 'family', 'financial', 'business', 'career',
                                        'personal_development', 'spiritual_growth', 'travel_experiences', 'other')),
  start_date      date,
  target_date     date,
  progress_mode   text not null default 'milestones' check (progress_mode in ('milestones', 'value', 'manual')),
  target_value    numeric(14,2) check (target_value is null or target_value > 0),
  current_value   numeric(14,2) not null default 0,
  unit            text,                          -- ₱, km, books, kg ...
  manual_progress numeric(5,2) check (manual_progress between 0 and 100),
  status          text not null default 'in_progress'
                    check (status in ('not_started', 'in_progress', 'on_hold', 'completed', 'abandoned')),
  notes           text,
  completed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, user_id),
  check (progress_mode <> 'value' or target_value is not null),
  check (target_date is null or start_date is null or target_date >= start_date)
);
create index idx_personal_goals_user on public.personal_goals(user_id, status);
create trigger trg_personal_goals_updated before update on public.personal_goals
  for each row execute function public.set_updated_at();

-- 27. goal_milestones
create table public.goal_milestones (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null,
  user_id      uuid not null,
  title        text not null check (length(trim(title)) > 0),
  target_date  date,
  is_completed boolean not null default false,
  completed_at timestamptz,
  sort_order   integer not null default 100,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.personal_goals(id, user_id) on delete cascade,
  check (is_completed = (completed_at is not null))
);
create index idx_goal_milestones_goal on public.goal_milestones(goal_id, sort_order);
create trigger trg_goal_milestones_updated before update on public.goal_milestones
  for each row execute function public.set_updated_at();

-- Progress check-ins, so each goal can chart its progress over time
create table public.goal_progress_entries (
  id         uuid primary key default gen_random_uuid(),
  goal_id    uuid not null,
  user_id    uuid not null,
  entry_date date not null,
  value      numeric(14,2) not null,
  note       text,
  created_at timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.personal_goals(id, user_id) on delete cascade
);
create index idx_goal_progress_goal on public.goal_progress_entries(goal_id, entry_date);

-- View: goal progress percentage, derived from the goal's progress mode
create view public.personal_goal_progress
with (security_invoker = true) as
select
  g.*,
  coalesce(ms.total, 0)     as milestones_total,
  coalesce(ms.completed, 0) as milestones_completed,
  case
    when g.status = 'completed' then 100.0
    when g.progress_mode = 'manual' then g.manual_progress
    when g.progress_mode = 'value' then least(100.0, round(g.current_value / g.target_value * 100, 1))
    when coalesce(ms.total, 0) = 0 then null           -- not enough data
    else round(ms.completed::numeric / ms.total * 100, 1)
  end as progress_percent
from public.personal_goals g
left join lateral (
  select count(*) as total, count(*) filter (where m.is_completed) as completed
  from public.goal_milestones m where m.goal_id = g.id
) ms on true;

-- ---------------------------------------------------------------------
-- 28. reminders (incl. important dates and appointments)
-- ---------------------------------------------------------------------
create table public.reminders (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  title             text not null check (length(trim(title)) > 0),
  description       text,
  reminder_type     text not null default 'reminder' check (reminder_type in ('reminder', 'important_date', 'appointment')),
  schedule_type     text not null default 'once' check (schedule_type in ('once', 'daily', 'weekly', 'monthly', 'yearly', 'custom')),
  starts_at         timestamptz not null,           -- first date + time it fires
  days_of_week      smallint[],                     -- weekly
  interval_days     integer check (interval_days is null or interval_days between 1 and 365),  -- custom: every N days
  ends_on           date,
  location          text,
  lead_minutes      integer not null default 0 check (lead_minutes >= 0),
  is_active         boolean not null default true,
  next_trigger_at   timestamptz,
  last_triggered_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (schedule_type <> 'weekly' or coalesce(array_length(days_of_week, 1), 0) > 0),
  check (schedule_type <> 'custom' or interval_days is not null)
);
create index idx_reminders_due on public.reminders(user_id, is_active, next_trigger_at);
create trigger trg_reminders_updated before update on public.reminders
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 29-30. habits and habit_logs
-- ---------------------------------------------------------------------
create table public.habits (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  name               text not null check (length(trim(name)) > 0),
  description        text,
  frequency          text not null default 'daily' check (frequency in ('daily', 'weekly')),
  target_per_period  integer not null default 1 check (target_per_period between 1 and 100),
  days_of_week       smallint[],
  color              text,
  icon               text,
  start_date         date not null default public.manila_today(),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, user_id)
);
create trigger trg_habits_updated before update on public.habits
  for each row execute function public.set_updated_at();

create table public.habit_logs (
  id         uuid primary key default gen_random_uuid(),
  habit_id   uuid not null,
  user_id    uuid not null,
  log_date   date not null,
  count      integer not null default 1 check (count > 0),
  note       text,
  created_at timestamptz not null default now(),
  foreign key (habit_id, user_id) references public.habits(id, user_id) on delete cascade,
  unique (habit_id, log_date)
);
create index idx_habit_logs_user_date on public.habit_logs(user_id, log_date);

-- ---------------------------------------------------------------------
-- 32. notification_logs: the in-app notification center
-- (Phone push notifications are NOT implemented; these show in the app.)
-- ---------------------------------------------------------------------
create table public.notification_logs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  business_id  uuid references public.businesses(id) on delete cascade,
  source       text not null check (source in ('reminder', 'low_stock', 'sync_error', 'unpaid_expense', 'task', 'operations', 'system')),
  severity     text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  title        text not null,
  body         text,
  link         text,                        -- in-app route, e.g. /inventory
  related_id   uuid,
  dedupe_key   text,                        -- stops the same alert being raised twice
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  dismissed_at timestamptz
);
create index idx_notifications_user_unread on public.notification_logs(user_id, created_at desc) where dismissed_at is null;
create unique index uq_notifications_dedupe on public.notification_logs(user_id, dedupe_key) where dedupe_key is not null;

-- ---------------------------------------------------------------------
-- Row Level Security: everything is private to its owner.
-- task_history is append-only from the app (no update/delete).
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['personal_tasks', 'task_occurrences', 'personal_goals', 'goal_milestones',
                           'goal_progress_entries', 'reminders', 'habits', 'habit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own: read" on public.%I for select using (user_id = auth.uid())', t);
    execute format('create policy "own: insert" on public.%I for insert with check (user_id = auth.uid())', t);
    execute format('create policy "own: update" on public.%I for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('create policy "own: delete" on public.%I for delete using (user_id = auth.uid())', t);
  end loop;
end $$;

alter table public.task_history enable row level security;
create policy "own: read"   on public.task_history for select using (user_id = auth.uid());
create policy "own: insert" on public.task_history for insert with check (user_id = auth.uid());

alter table public.notification_logs enable row level security;
create policy "own: read"   on public.notification_logs for select using (user_id = auth.uid());
create policy "own: update" on public.notification_logs for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own: delete" on public.notification_logs for delete using (user_id = auth.uid());
