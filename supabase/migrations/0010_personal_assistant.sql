-- =====================================================================
-- Migration 0010: Personal Assistant engine (Phase 4)
-- Run TENTH. Safe to run more than once.
--
-- Task carryover rules (Asia/Manila):
--  * Each task has one row per scheduled day (task_occurrences), unique on
--    (task, original due date) -> the same day can never exist twice.
--  * At midnight, unfinished tasks are CARRIED: the same row moves to the
--    new day (active_date changes, original_due_date never does).
--  * A task never appears twice on the same day. If a recurring task is
--    already scheduled today, yesterday's unfinished one is marked
--    "missed" instead of carried (this is also the default for recurring
--    tasks; one-off tasks carry by default; both can be changed).
--  * Every event is written to task_history. Nothing is deleted.
--  * The rollover is safe to run any number of times.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Does a task fall on a given date?
-- ---------------------------------------------------------------------
create or replace function public.task_occurs_on(t public.personal_tasks, d date)
returns boolean
language plpgsql
stable
as $$
declare
  last_day int;
begin
  if not t.is_active or t.cancelled_at is not null then
    return false;
  end if;
  if t.recurrence_type = 'none' then
    return d = t.due_date;
  end if;
  if d < t.recurrence_start or (t.recurrence_end is not null and d > t.recurrence_end) then
    return false;
  end if;
  case t.recurrence_type
    when 'daily' then return true;
    when 'weekdays' then return extract(isodow from d) between 1 and 5;
    when 'weekly' then return extract(dow from d)::smallint = any (t.recurrence_days);
    when 'monthly' then
      last_day := extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int;
      return extract(day from d)::int = least(t.recurrence_day_of_month, last_day);
    when 'interval' then return ((d - t.recurrence_start) % t.recurrence_interval) = 0;
    else return false;
  end case;
end;
$$;

-- ---------------------------------------------------------------------
-- Create the occurrences of one task between two dates (never duplicates)
-- ---------------------------------------------------------------------
create or replace function public.ensure_task_occurrences(p_task uuid, p_from date, p_to date)
returns integer
language plpgsql
as $$
declare
  t public.personal_tasks;
  d date;
  n integer := 0;
  added integer;
begin
  select * into t from public.personal_tasks where id = p_task;
  if not found or p_from > p_to then
    return 0;
  end if;
  if t.recurrence_type = 'none' then
    if t.is_active and t.cancelled_at is null and t.due_date between p_from and p_to then
      insert into public.task_occurrences (task_id, user_id, original_due_date, active_date)
      values (t.id, t.user_id, t.due_date, t.due_date)
      on conflict (task_id, original_due_date) do nothing;
      get diagnostics n = row_count;
    end if;
    return n;
  end if;
  d := greatest(p_from, t.recurrence_start);
  while d <= p_to loop
    if public.task_occurs_on(t, d) then
      insert into public.task_occurrences (task_id, user_id, original_due_date, active_date)
      values (t.id, t.user_id, d, d)
      on conflict (task_id, original_due_date) do nothing;
      get diagnostics added = row_count;
      n := n + added;
    end if;
    d := d + 1;
  end loop;
  return n;
end;
$$;

-- Log "created" for every new occurrence
create or replace function public.log_occurrence_created()
returns trigger
language plpgsql
as $$
begin
  insert into public.task_history (user_id, task_id, occurrence_id, event, to_date)
  values (new.user_id, new.task_id, new.id, 'created', new.active_date);
  return new;
end;
$$;

drop trigger if exists trg_occurrence_created on public.task_occurrences;
create trigger trg_occurrence_created after insert on public.task_occurrences
  for each row execute function public.log_occurrence_created();

-- ---------------------------------------------------------------------
-- Keep occurrences in step when a task is created or edited
-- ---------------------------------------------------------------------
create or replace function public.sync_task_occurrences()
returns trigger
language plpgsql
as $$
declare
  today date := public.manila_today();
begin
  if tg_op = 'INSERT' then
    if new.recurrence_type = 'none' then
      perform public.ensure_task_occurrences(new.id, new.due_date, new.due_date);
    else
      perform public.ensure_task_occurrences(new.id, today, today);
    end if;
    return new;
  end if;

  -- UPDATE
  if (not new.is_active or new.cancelled_at is not null) and (old.is_active and old.cancelled_at is null) then
    -- task stopped: dismiss whatever is still open
    with c as (
      update public.task_occurrences
         set status = 'cancelled', cancelled_at = now()
       where task_id = new.id and status = 'pending'
      returning id, active_date
    )
    insert into public.task_history (user_id, task_id, occurrence_id, event, from_date, details)
    select new.user_id, new.id, c.id, 'cancelled', c.active_date, '{"reason": "task stopped"}'::jsonb from c;
    return new;
  end if;

  if new.recurrence_type = 'none' and new.due_date is distinct from old.due_date then
    -- one-off task moved to a new due date: move its open occurrence
    update public.task_occurrences
       set original_due_date = new.due_date,
           active_date = new.due_date
     where task_id = new.id and status = 'pending'
       and not exists (select 1 from public.task_occurrences o2 where o2.task_id = new.id and o2.original_due_date = new.due_date);
    perform public.ensure_task_occurrences(new.id, new.due_date, new.due_date);
    insert into public.task_history (user_id, task_id, event, from_date, to_date, details)
    values (new.user_id, new.id, 'edited', old.due_date, new.due_date, '{"field": "due_date"}'::jsonb);
  elsif new.recurrence_type <> 'none' then
    -- schedule may have changed: make sure today matches the new schedule
    perform public.ensure_task_occurrences(new.id, today, today);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_task_occurrences on public.personal_tasks;
create trigger trg_sync_task_occurrences after insert or update on public.personal_tasks
  for each row execute function public.sync_task_occurrences();

-- ---------------------------------------------------------------------
-- THE DAILY ROLLOVER
-- ---------------------------------------------------------------------
create or replace function public.run_task_rollover(p_user uuid, p_date date default public.manila_today())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  prefs record;
  t record;
  o record;
  behavior text;
  gen_from date;
  generated integer := 0;
  carried integer := 0;
  missed integer := 0;
  cancelled integer := 0;
begin
  if auth.uid() is not null and auth.uid() <> p_user then
    raise exception 'You can only run the rollover for yourself.';
  end if;
  perform pg_advisory_xact_lock(hashtext('hwyl-rollover:' || p_user::text));

  select one_off_missed_behavior, recurring_missed_behavior, last_rollover_date
    into prefs from profiles where id = p_user;
  if not found then
    return jsonb_build_object('error', 'no profile');
  end if;

  -- 1. Create today's (and any skipped days') occurrences for recurring tasks.
  --    Looks back at most 7 days if the job didn't run for a while.
  gen_from := greatest(coalesce(prefs.last_rollover_date + 1, p_date), p_date - 7);
  for t in select id from personal_tasks
            where user_id = p_user and is_active and cancelled_at is null and recurrence_type <> 'none'
  loop
    generated := generated + ensure_task_occurrences(t.id, gen_from, p_date);
  end loop;

  -- 2. Deal with everything still open from before today.
  --    Newest first, so the most recent one is the one that gets carried.
  for o in
    select occ.id, occ.task_id, occ.active_date, occ.original_due_date,
           pt.recurrence_type, pt.carryover_behavior, pt.is_active, pt.cancelled_at
      from task_occurrences occ
      join personal_tasks pt on pt.id = occ.task_id
     where occ.user_id = p_user and occ.status = 'pending' and occ.active_date < p_date
     order by occ.task_id, occ.original_due_date desc
  loop
    if not o.is_active or o.cancelled_at is not null then
      update task_occurrences set status = 'cancelled', cancelled_at = now() where id = o.id;
      insert into task_history (user_id, task_id, occurrence_id, event, from_date, details)
      values (p_user, o.task_id, o.id, 'cancelled', o.active_date, '{"reason": "task stopped"}');
      cancelled := cancelled + 1;
      continue;
    end if;

    behavior := coalesce(o.carryover_behavior,
                         case when o.recurrence_type = 'none' then prefs.one_off_missed_behavior
                              else prefs.recurring_missed_behavior end);

    if behavior = 'carry_over' and not exists (
         select 1 from task_occurrences x
          where x.task_id = o.task_id and x.status = 'pending' and x.active_date = p_date and x.id <> o.id)
    then
      update task_occurrences
         set active_date = p_date,
             carryover_count = carryover_count + 1,
             last_carried_over_at = now()
       where id = o.id;
      insert into task_history (user_id, task_id, occurrence_id, event, from_date, to_date)
      values (p_user, o.task_id, o.id, 'carried_over', o.active_date, p_date);
      carried := carried + 1;
    else
      update task_occurrences set status = 'missed' where id = o.id;
      insert into task_history (user_id, task_id, occurrence_id, event, from_date, details)
      values (p_user, o.task_id, o.id, 'missed', o.active_date,
              case when behavior = 'carry_over' then '{"reason": "already scheduled today"}'::jsonb else '{}'::jsonb end);
      missed := missed + 1;
    end if;
  end loop;

  update profiles set last_rollover_date = greatest(coalesce(last_rollover_date, p_date), p_date) where id = p_user;

  if carried > 0 then
    insert into notification_logs (user_id, source, severity, title, body, link, dedupe_key)
    values (p_user, 'task', 'info',
            carried || ' unfinished task' || case when carried = 1 then '' else 's' end || ' carried over to today',
            'They keep their original due date so you can see how long they have waited.',
            '/personal', 'rollover:' || p_date)
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
  end if;

  return jsonb_build_object('date', p_date, 'generated', generated, 'carried', carried, 'missed', missed, 'cancelled', cancelled);
end;
$$;

-- What the website calls (for "Run carryover now", and on opening Mika's page)
create or replace function public.run_my_task_rollover()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select public.run_task_rollover(auth.uid(), public.manila_today())
$$;

-- What the scheduled job calls just after midnight, Manila time
create or replace function public.run_task_rollover_all()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  u record;
  n integer := 0;
begin
  for u in select id from profiles where rollover_enabled loop
    begin
      perform public.run_task_rollover(u.id, public.manila_today());
      n := n + 1;
    exception when others then
      raise warning 'Rollover failed for %: %', u.id, sqlerrm;  -- one bad user never blocks the rest
    end;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- Complete / reopen / dismiss a task (each with its history entry)
-- ---------------------------------------------------------------------
create or replace function public.set_task_occurrence_status(p_occurrence uuid, p_action text)
returns public.task_occurrences
language plpgsql
as $$
declare
  o public.task_occurrences;
  today date := public.manila_today();
begin
  select * into o from public.task_occurrences where id = p_occurrence for update;
  if not found then
    raise exception 'Task not found.';
  end if;

  if p_action = 'complete' then
    if o.status = 'completed' then return o; end if;
    update public.task_occurrences
       set status = 'completed', completed_at = now(), completed_on = today, cancelled_at = null
     where id = o.id returning * into o;
    insert into public.task_history (user_id, task_id, occurrence_id, event, from_date)
    values (o.user_id, o.task_id, o.id, 'completed', o.active_date);
  elsif p_action = 'reopen' then
    if o.status = 'pending' then return o; end if;
    update public.task_occurrences
       set status = 'pending', completed_at = null, completed_on = null, cancelled_at = null,
           active_date = greatest(active_date, today)
     where id = o.id returning * into o;
    insert into public.task_history (user_id, task_id, occurrence_id, event, to_date)
    values (o.user_id, o.task_id, o.id, 'reopened', o.active_date);
  elsif p_action = 'dismiss' then
    if o.status = 'cancelled' then return o; end if;
    update public.task_occurrences
       set status = 'cancelled', cancelled_at = now(), completed_at = null, completed_on = null
     where id = o.id returning * into o;
    insert into public.task_history (user_id, task_id, occurrence_id, event, from_date)
    values (o.user_id, o.task_id, o.id, 'cancelled', o.active_date);
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return o;
end;
$$;

-- ---------------------------------------------------------------------
-- REMINDERS: work out the next time a reminder should fire
-- ---------------------------------------------------------------------
create or replace function public.reminder_next(r public.reminders, p_after timestamptz)
returns timestamptz
language plpgsql
stable
as $$
declare
  start_local timestamp := r.starts_at at time zone 'Asia/Manila';
  after_local timestamp := p_after at time zone 'Asia/Manila';
  tod time := start_local::time;
  d date;
  cand timestamp;
  i integer;
  dom int := extract(day from start_local)::int;
  last_day int;
begin
  if r.starts_at > p_after then
    cand := start_local;
  elsif r.schedule_type = 'once' then
    return null;
  elsif r.schedule_type = 'daily' then
    cand := after_local::date + tod;
    if cand <= after_local then cand := cand + interval '1 day'; end if;
  elsif r.schedule_type = 'weekly' then
    cand := null;
    for i in 0..7 loop
      d := after_local::date + i;
      if extract(dow from d)::smallint = any (r.days_of_week) and d + tod > after_local then
        cand := d + tod; exit;
      end if;
    end loop;
  elsif r.schedule_type = 'monthly' then
    d := date_trunc('month', after_local)::date;
    for i in 0..13 loop
      last_day := extract(day from (d + interval '1 month - 1 day'))::int;
      cand := (d + (least(dom, last_day) - 1)) + tod;
      exit when cand > after_local;
      d := (d + interval '1 month')::date;
    end loop;
  elsif r.schedule_type = 'yearly' then
    for i in 0..2 loop
      d := make_date(extract(year from after_local)::int + i, extract(month from start_local)::int, 1);
      last_day := extract(day from (d + interval '1 month - 1 day'))::int;
      cand := (d + (least(dom, last_day) - 1)) + tod;
      exit when cand > after_local;
    end loop;
  elsif r.schedule_type = 'custom' then
    i := ceil(extract(epoch from (after_local - start_local)) / (r.interval_days * 86400.0))::int;
    cand := start_local + make_interval(days => i * r.interval_days);
    if cand <= after_local then cand := cand + make_interval(days => r.interval_days); end if;
  end if;

  if cand is null then return null; end if;
  if r.ends_on is not null and cand::date > r.ends_on then return null; end if;
  return cand at time zone 'Asia/Manila';
end;
$$;

create or replace function public.reminders_set_next()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT'
     or new.starts_at is distinct from old.starts_at or new.schedule_type is distinct from old.schedule_type
     or new.days_of_week is distinct from old.days_of_week or new.interval_days is distinct from old.interval_days
     or new.ends_on is distinct from old.ends_on or (new.is_active and not old.is_active) then
    new.next_trigger_at := case when new.is_active then public.reminder_next(new, now()) end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_reminders_next on public.reminders;
create trigger trg_reminders_next before insert or update on public.reminders
  for each row execute function public.reminders_set_next();

-- Turn due reminders into notifications. Missed repeats (e.g. while the
-- job was off) are skipped rather than flooding you with old alerts.
create or replace function public.process_due_reminders(p_user uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reminders;
  n integer := 0;
  who uuid := coalesce(auth.uid(), p_user);
begin
  for r in
    select * from reminders
     where is_active and next_trigger_at is not null
       and next_trigger_at - make_interval(mins => lead_minutes) <= now()
       and (who is null or user_id = who)
     for update skip locked
  loop
    insert into notification_logs (user_id, source, severity, title, body, link, related_id, dedupe_key)
    values (r.user_id, 'reminder',
            case when r.reminder_type = 'appointment' then 'warning' else 'info' end,
            r.title,
            initcap(replace(r.reminder_type, '_', ' ')) || ' · ' ||
              to_char(r.next_trigger_at at time zone 'Asia/Manila', 'Dy, Mon FMDD, FMHH12:MI AM') ||
              coalesce(' · ' || nullif(r.location, ''), ''),
            '/personal?tab=reminders', r.id,
            'reminder:' || r.id || ':' || extract(epoch from r.next_trigger_at)::bigint)
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;

    update reminders
       set last_triggered_at = r.next_trigger_at,
           next_trigger_at = public.reminder_next(r, greatest(r.next_trigger_at, now()))
     where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.process_my_reminders()
returns integer
language sql
security definer
set search_path = public
as $$
  select public.process_due_reminders(auth.uid())
$$;

-- ---------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------
revoke all on function public.run_task_rollover(uuid, date) from public, anon, authenticated;
revoke all on function public.run_task_rollover_all() from public, anon, authenticated;
revoke all on function public.process_due_reminders(uuid) from public, anon, authenticated;
grant execute on function public.run_my_task_rollover() to authenticated;
grant execute on function public.process_my_reminders() to authenticated;
grant execute on function public.set_task_occurrence_status(uuid, text) to authenticated;
grant execute on function public.task_occurs_on(public.personal_tasks, date) to authenticated;
grant execute on function public.ensure_task_occurrences(uuid, date, date) to authenticated;
grant execute on function public.reminder_next(public.reminders, timestamptz) to authenticated;
