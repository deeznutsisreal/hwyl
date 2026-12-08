-- =====================================================================
-- Migration 0016: Staff attendance (staff logins, clock in/out, café
-- network restriction, audited corrections)
-- Run SIXTEENTH, after 0015. Safe to run more than once.
--
-- What it adds:
--  * Staff logins are linked to an employee record (employees.user_id).
--    Staff are NOT business members, so they can never read sales,
--    expenses or any other business data. They only see their own
--    attendance, through my_staff_profile().
--  * Staff clock in/out ONLY through the server (the Vercel function
--    /api/attendance), which calls attendance_clock() with the service
--    role. The website itself cannot call it, so the café-network check
--    can't be skipped.
--  * Optional café-network restriction (attendance_settings).
--  * Owners/managers can correct times with a reason; every correction
--    is kept in attendance_edits (original value, new value, who, why,
--    when). Corrections without a reason are refused by the database.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Staff login link
-- ---------------------------------------------------------------------
alter table public.employees add column if not exists login_email text;
create unique index if not exists uq_employees_user on public.employees(user_id) where user_id is not null;

-- ---------------------------------------------------------------------
-- 2. Attendance record details (who/where a clock event came from)
-- ---------------------------------------------------------------------
alter table public.attendance_records add column if not exists clock_in_source  text check (clock_in_source  in ('staff_app', 'manager'));
alter table public.attendance_records add column if not exists clock_out_source text check (clock_out_source in ('staff_app', 'manager'));
alter table public.attendance_records add column if not exists clock_in_ip  inet;
alter table public.attendance_records add column if not exists clock_out_ip inet;

-- One open shift per person, ever (a second clock-in can't slip through)
create unique index if not exists uq_attendance_one_open_shift
  on public.attendance_records(employee_id) where clock_in is not null and clock_out is null;

-- A shift can't be longer than a day
do $$ begin
  alter table public.attendance_records add constraint attendance_max_24h
    check (clock_in is null or clock_out is null or clock_out - clock_in <= interval '24 hours');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 3. Café-network restriction (owner/manager setting)
-- ---------------------------------------------------------------------
create table if not exists public.attendance_settings (
  business_id         uuid primary key references public.businesses(id) on delete cascade,
  restrict_to_network boolean not null default false,
  allowed_networks    cidr[] not null default '{}',
  updated_by          uuid references auth.users(id) on delete set null,
  updated_at          timestamptz not null default now(),
  check (not restrict_to_network or cardinality(allowed_networks) > 0)
);

create or replace function public.attendance_settings_validate()
returns trigger
language plpgsql
set search_path = public
as $$
declare n cidr;
begin
  if cardinality(new.allowed_networks) > 20 then
    raise exception 'Add at most 20 café networks.' using errcode = '22023';
  end if;
  foreach n in array new.allowed_networks loop
    if (family(n) = 4 and masklen(n) < 16) or (family(n) = 6 and masklen(n) < 32) then
      raise exception '% is too wide: it would cover far more than the café. Use the café''s own address.', n using errcode = '22023';
    end if;
    if n <<= any (array['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','127.0.0.0/8','169.254.0.0/16','100.64.0.0/10',
                        'fc00::/7','fe80::/10','::1/128']::cidr[]) then
      raise exception '% is a private (inside-the-router) address. Use the café''s PUBLIC address from "Detect this device''s network".', n using errcode = '22023';
    end if;
  end loop;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;
drop trigger if exists trg_attendance_settings_validate on public.attendance_settings;
create trigger trg_attendance_settings_validate before insert or update on public.attendance_settings
  for each row execute function public.attendance_settings_validate();

-- ---------------------------------------------------------------------
-- 4. Audit trail of corrections (append-only)
-- ---------------------------------------------------------------------
create table if not exists public.attendance_edits (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  attendance_id    uuid,                 -- kept even if the record is later removed
  employee_id      uuid not null,
  work_date        date not null,
  action           text not null check (action in ('created', 'corrected', 'deleted')),
  old_clock_in     timestamptz,
  old_clock_out    timestamptz,
  new_clock_in     timestamptz,
  new_clock_out    timestamptz,
  reason           text not null check (length(trim(reason)) between 5 and 500),
  edited_by        uuid references auth.users(id) on delete set null,
  edited_at        timestamptz not null default now()
);
create index if not exists idx_attendance_edits_business on public.attendance_edits(business_id, edited_at desc);
create index if not exists idx_attendance_edits_record on public.attendance_edits(attendance_id);

-- ---------------------------------------------------------------------
-- 5. Idempotency: a repeated tap / retry returns the first answer
-- ---------------------------------------------------------------------
create table if not exists public.attendance_requests (
  request_id  uuid primary key,
  user_id     uuid not null,
  action      text not null,
  response    jsonb not null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 6. Corrections need a reason, and are logged
-- ---------------------------------------------------------------------
create or replace function public.attendance_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := nullif(trim(coalesce(current_setting('hwyl.attendance_edit_reason', true), '')), '');
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;     -- cascades (e.g. removing the whole business)
    if (old.clock_in is not null or old.clock_out is not null) and v_reason is null then
      raise exception 'Attendance with clock times can''t be deleted without a reason.' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.employee_id <> old.employee_id or new.business_id <> old.business_id then
    raise exception 'An attendance record can''t be moved to another person.' using errcode = '42501';
  end if;

  -- Filling an empty time (normal clock in / clock out) is fine.
  -- Changing a time that was already recorded is a correction: it needs a reason.
  if ((old.clock_in  is not null and new.clock_in  is distinct from old.clock_in)
   or (old.clock_out is not null and new.clock_out is distinct from old.clock_out)
   or new.work_date <> old.work_date)
     and v_reason is null then
    raise exception 'Clock times can only be changed with "Correct times", which asks for a reason.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_attendance_guard on public.attendance_records;
create trigger trg_attendance_guard before update or delete on public.attendance_records
  for each row execute function public.attendance_guard();

create or replace function public.attendance_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reason text := nullif(trim(coalesce(current_setting('hwyl.attendance_edit_reason', true), '')), '');
  v_editor uuid := coalesce(auth.uid(), nullif(current_setting('hwyl.attendance_editor', true), '')::uuid);
begin
  if v_reason is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    insert into attendance_edits (business_id, attendance_id, employee_id, work_date, action, new_clock_in, new_clock_out, reason, edited_by)
    values (new.business_id, new.id, new.employee_id, new.work_date, 'created', new.clock_in, new.clock_out, v_reason, v_editor);
  elsif tg_op = 'UPDATE' then
    if new.clock_in is distinct from old.clock_in or new.clock_out is distinct from old.clock_out or new.work_date <> old.work_date then
      insert into attendance_edits (business_id, attendance_id, employee_id, work_date, action, old_clock_in, old_clock_out, new_clock_in, new_clock_out, reason, edited_by)
      values (new.business_id, new.id, new.employee_id, new.work_date, 'corrected', old.clock_in, old.clock_out, new.clock_in, new.clock_out, v_reason, v_editor);
    end if;
  else
    insert into attendance_edits (business_id, attendance_id, employee_id, work_date, action, old_clock_in, old_clock_out, reason, edited_by)
    values (old.business_id, old.id, old.employee_id, old.work_date, 'deleted', old.clock_in, old.clock_out, v_reason, v_editor);
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists trg_attendance_audit on public.attendance_records;
create trigger trg_attendance_audit after insert or update or delete on public.attendance_records
  for each row execute function public.attendance_audit();

-- ---------------------------------------------------------------------
-- 7. A staff login never creates a business of its own
-- ---------------------------------------------------------------------
create or replace function public.businesses_block_staff_accounts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.created_by is not null
     and exists (select 1 from employees where user_id = new.created_by)
     and not exists (select 1 from business_members where user_id = new.created_by) then
    raise exception 'This is a staff account. It can only be used for attendance.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_businesses_block_staff on public.businesses;
create trigger trg_businesses_block_staff before insert on public.businesses
  for each row execute function public.businesses_block_staff_accounts();

-- ---------------------------------------------------------------------
-- 8. Which app does this login get?  'member' | 'staff' | 'new'
-- ---------------------------------------------------------------------
create or replace function public.my_app_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from business_members where user_id = auth.uid()) then 'member'
    when exists (select 1 from employees where user_id = auth.uid()) then 'staff'
    else 'new'
  end
$$;

-- ---------------------------------------------------------------------
-- 9. The staff member's own view (no business data)
-- ---------------------------------------------------------------------
create or replace function public.my_staff_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e employees;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  select * into e from employees where user_id = auth.uid();
  if not found then
    return jsonb_build_object('linked', false);
  end if;
  return jsonb_build_object(
    'linked', true,
    'active', e.employment_status = 'active',
    'employee', jsonb_build_object('id', e.id, 'full_name', e.full_name, 'nickname', e.nickname, 'position', e.position),
    'business', (select jsonb_build_object('name', b.name, 'logo_url', b.logo_url) from businesses b where b.id = e.business_id),
    'restricted', coalesce((select s.restrict_to_network from attendance_settings s where s.business_id = e.business_id), false),
    'today', v_today,
    'open_shift', (select jsonb_build_object('id', a.id, 'work_date', a.work_date, 'clock_in', a.clock_in)
                     from attendance_records a where a.employee_id = e.id and a.clock_in is not null and a.clock_out is null),
    'today_shift', (select jsonb_build_object('start_time', s.start_time, 'end_time', s.end_time)
                      from employee_schedules s where s.employee_id = e.id and s.shift_date = v_today order by s.start_time limit 1),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('work_date', a.work_date, 'clock_in', a.clock_in, 'clock_out', a.clock_out, 'status', a.status,
                                                             'corrected', exists (select 1 from attendance_edits x where x.attendance_id = a.id))
                                          order by a.work_date desc)
                          from (select * from attendance_records r where r.employee_id = e.id and r.work_date >= v_today - 13
                                order by r.work_date desc limit 14) a), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Clock in / out (server only: called by /api/attendance with the
--     service role, after it has checked the login and read the client
--     IP from Vercel's trusted header). p_ip is NULL when the server
--     couldn't determine the IP reliably.
-- ---------------------------------------------------------------------
create or replace function public.attendance_clock(p_user uuid, p_action text, p_ip text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e        employees;
  s        attendance_settings;
  v_ip     inet;
  v_now    timestamptz := now();
  v_today  date := (now() at time zone 'Asia/Manila')::date;
  v_open   attendance_records;
  v_rec    attendance_records;
  v_start  time;
  v_status text;
  v_resp   jsonb;
  v_prev   attendance_requests;
begin
  if p_user is null or p_request_id is null or p_action not in ('clock_in', 'clock_out') then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', 'Something was missing from the request. Please try again.');
  end if;

  select * into e from employees where user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_staff', 'message', 'This login isn''t linked to a staff member. Ask the owner to set up your attendance login.');
  end if;
  if e.employment_status <> 'active' then
    return jsonb_build_object('ok', false, 'code', 'inactive', 'message', 'Your staff record isn''t active. Please talk to the owner or manager.');
  end if;

  -- Same request again (double tap, network retry): give the first answer back
  select * into v_prev from attendance_requests where request_id = p_request_id;
  if found then
    if v_prev.user_id <> p_user then
      return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', 'Please try again.');
    end if;
    return v_prev.response || jsonb_build_object('replayed', true);
  end if;

  begin
    v_ip := nullif(trim(p_ip), '')::inet;
  exception when others then
    v_ip := null;
  end;

  select * into s from attendance_settings where business_id = e.business_id;
  if found and s.restrict_to_network then
    if v_ip is null then
      return jsonb_build_object('ok', false, 'code', 'network_unknown',
        'message', 'We couldn''t confirm you''re on the café network, so attendance is paused. Connect to the café Wi-Fi and try again, or ask a manager to record it for you.');
    end if;
    if not (v_ip <<= any (s.allowed_networks)) then
      return jsonb_build_object('ok', false, 'code', 'network_not_allowed', 'ip', host(v_ip),
        'message', 'You need to be on the café Wi-Fi to clock in or out. Turn off mobile data, connect to the café Wi-Fi, and try again.');
    end if;
  end if;

  select * into v_open from attendance_records
   where employee_id = e.id and clock_in is not null and clock_out is null
   for update;

  if p_action = 'clock_in' then
    if v_open.id is not null then
      return jsonb_build_object('ok', false, 'code', 'already_clocked_in', 'clock_in', v_open.clock_in,
        'message', 'You''re already clocked in.');
    end if;
    select * into v_rec from attendance_records where employee_id = e.id and work_date = v_today for update;
    if v_rec.id is not null and v_rec.clock_out is not null then
      return jsonb_build_object('ok', false, 'code', 'already_completed_today',
        'message', 'You already clocked in and out today. If that''s wrong, ask a manager to correct it.');
    end if;

    select min(start_time) into v_start from employee_schedules where employee_id = e.id and shift_date = v_today;
    v_status := case when v_start is not null and v_now > ((v_today + v_start) at time zone 'Asia/Manila') + interval '10 minutes'
                     then 'late' else 'present' end;

    if v_rec.id is not null then
      update attendance_records
         set clock_in = v_now, clock_in_ip = v_ip, clock_in_source = 'staff_app', status = v_status
       where id = v_rec.id
       returning * into v_rec;
    else
      insert into attendance_records (business_id, employee_id, schedule_id, work_date, clock_in, clock_in_ip, clock_in_source, status)
      values (e.business_id, e.id,
              (select id from employee_schedules where employee_id = e.id and shift_date = v_today order by start_time limit 1),
              v_today, v_now, v_ip, 'staff_app', v_status)
      returning * into v_rec;
    end if;
    v_resp := jsonb_build_object('ok', true, 'action', 'clock_in', 'at', v_now, 'work_date', v_rec.work_date, 'status', v_status);

  else
    if v_open.id is null then
      return jsonb_build_object('ok', false, 'code', 'not_clocked_in', 'message', 'You''re not clocked in, so there''s nothing to clock out of.');
    end if;
    if v_now - v_open.clock_in < interval '1 minute' then
      return jsonb_build_object('ok', false, 'code', 'too_soon', 'clock_in', v_open.clock_in,
        'message', 'You clocked in less than a minute ago. If you really mean to clock out, wait a moment and try again.');
    end if;
    if v_now - v_open.clock_in > interval '24 hours' then
      return jsonb_build_object('ok', false, 'code', 'shift_too_long', 'clock_in', v_open.clock_in,
        'message', 'Your last clock-in was more than a day ago. Ask a manager to correct that shift.');
    end if;
    update attendance_records
       set clock_out = v_now, clock_out_ip = v_ip, clock_out_source = 'staff_app'
     where id = v_open.id
     returning * into v_rec;
    v_resp := jsonb_build_object('ok', true, 'action', 'clock_out', 'at', v_now, 'clock_in', v_rec.clock_in, 'work_date', v_rec.work_date);
  end if;

  insert into attendance_requests (request_id, user_id, action, response) values (p_request_id, p_user, p_action, v_resp);
  delete from attendance_requests where created_at < now() - interval '3 days';
  return v_resp;
end;
$$;

-- Is this login on the café network right now? (server only)
-- Staff get yes/no; owners/managers also get the detected address so they
-- can add it in Settings. The allowed list itself is never returned.
create or replace function public.attendance_network_check(p_user uuid, p_ip text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_business uuid;
  v_manager  boolean := false;
  v_ip       inet;
  s          attendance_settings;
begin
  select business_id into v_business from employees where user_id = p_user;
  if v_business is null then
    select business_id into v_business from business_members where user_id = p_user and role in ('owner', 'manager') order by created_at limit 1;
    v_manager := v_business is not null;
  end if;
  if v_business is null then
    return jsonb_build_object('ok', false, 'code', 'not_staff');
  end if;
  begin v_ip := nullif(trim(p_ip), '')::inet; exception when others then v_ip := null; end;
  select * into s from attendance_settings where business_id = v_business;
  return jsonb_build_object(
    'ok', true,
    'restricted', coalesce(s.restrict_to_network, false),
    'detected', v_ip is not null,
    'allowed', case when v_ip is null then false
                    when coalesce(s.restrict_to_network, false) then v_ip <<= any (s.allowed_networks)
                    else true end,
    'in_list', v_ip is not null and coalesce(v_ip <<= any (s.allowed_networks), false),
    'ip', case when v_manager then host(v_ip) end
  );
end;
$$;

-- What the server needs to check before managing a staff login.
-- Returns the employee if p_actor is an owner/manager of their business.
create or replace function public.staff_login_context(p_employee uuid, p_actor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare e employees;
begin
  select * into e from employees where id = p_employee;
  if not found or not exists (select 1 from business_members m where m.business_id = e.business_id and m.user_id = p_actor and m.role in ('owner', 'manager')) then
    return null;
  end if;
  return jsonb_build_object('employee_id', e.id, 'business_id', e.business_id, 'full_name', e.full_name, 'user_id', e.user_id, 'login_email', e.login_email, 'active', e.employment_status = 'active');
end;
$$;

create or replace function public.link_staff_login(p_employee uuid, p_user uuid, p_email text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.staff_login_context(p_employee, p_actor) is null then
    raise exception 'Only the owner or a manager can do this.' using errcode = '42501';
  end if;
  if exists (select 1 from business_members where user_id = p_user) then
    raise exception 'That login belongs to an owner or manager, so it can''t be a staff login.' using errcode = '22023';
  end if;
  if exists (select 1 from employees where user_id = p_user and id <> p_employee) then
    raise exception 'That login is already linked to another staff member.' using errcode = '22023';
  end if;
  update employees set user_id = p_user, login_email = lower(trim(p_email)) where id = p_employee and user_id is null;
  if not found then
    raise exception 'This staff member already has a login.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.unlink_staff_login(p_employee uuid, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_user uuid;
begin
  if public.staff_login_context(p_employee, p_actor) is null then
    raise exception 'Only the owner or a manager can do this.' using errcode = '42501';
  end if;
  select user_id into v_user from employees where id = p_employee for update;
  update employees set user_id = null, login_email = null where id = p_employee;
  return v_user;
end;
$$;

-- ---------------------------------------------------------------------
-- 11. Owner/manager correction (the only way to change recorded times)
-- ---------------------------------------------------------------------
create or replace function public.correct_attendance(
  p_record    uuid,
  p_employee  uuid,
  p_work_date date,
  p_clock_in  timestamptz,
  p_clock_out timestamptz,
  p_reason    text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec      attendance_records;
  v_business uuid;
  v_emp      uuid;
  v_date     date;
  v_reason   text := trim(coalesce(p_reason, ''));
  v_in_day   date;
begin
  if length(v_reason) < 5 or length(v_reason) > 500 then
    raise exception 'Please give a reason (at least 5 characters) for the correction.' using errcode = '22023';
  end if;

  if p_record is not null then
    select * into v_rec from attendance_records where id = p_record for update;
    if not found then raise exception 'Attendance record not found.' using errcode = 'P0002'; end if;
    v_business := v_rec.business_id; v_emp := v_rec.employee_id; v_date := coalesce(p_work_date, v_rec.work_date);
  else
    select business_id into v_business from employees where id = p_employee;
    if v_business is null then raise exception 'Staff member not found.' using errcode = 'P0002'; end if;
    v_emp := p_employee; v_date := p_work_date;
    if v_date is null then raise exception 'Choose the day.' using errcode = '22023'; end if;
  end if;

  -- Server-side permission check (the website hiding buttons is not enough)
  if not public.is_business_manager(v_business) then
    raise exception 'Only the owner or a manager can correct attendance.' using errcode = '42501';
  end if;

  if p_clock_in is null and p_clock_out is not null then
    raise exception 'A clock-out needs a clock-in.' using errcode = '22023';
  end if;
  if p_clock_out is not null and p_clock_out <= p_clock_in then
    raise exception 'Clock-out must be after clock-in.' using errcode = '22023';
  end if;
  if p_clock_out - p_clock_in > interval '24 hours' then
    raise exception 'A shift can''t be longer than 24 hours.' using errcode = '22023';
  end if;
  if p_clock_in > now() + interval '5 minutes' or p_clock_out > now() + interval '5 minutes' then
    raise exception 'Times can''t be in the future.' using errcode = '22023';
  end if;
  if p_clock_in is not null then
    v_in_day := (p_clock_in at time zone 'Asia/Manila')::date;
    if v_in_day not between v_date - 1 and v_date + 1 then
      raise exception 'The clock-in must be on (or next to) the work day %.', to_char(v_date, 'Mon FMDD') using errcode = '22023';
    end if;
  end if;

  if p_record is not null
     and p_clock_in is not distinct from v_rec.clock_in
     and p_clock_out is not distinct from v_rec.clock_out
     and v_date = v_rec.work_date then
    raise exception 'Nothing changed.' using errcode = '22023';
  end if;

  perform set_config('hwyl.attendance_edit_reason', v_reason, true);
  perform set_config('hwyl.attendance_editor', auth.uid()::text, true);

  if p_record is not null then
    update attendance_records
       set clock_in = p_clock_in, clock_out = p_clock_out, work_date = v_date,
           clock_in_source  = case when p_clock_in  is distinct from clock_in  then 'manager' else clock_in_source end,
           clock_out_source = case when p_clock_out is distinct from clock_out then 'manager' else clock_out_source end,
           status = case when status in ('absent', 'day_off', 'on_leave') and p_clock_in is not null then 'present' else status end
     where id = p_record
     returning * into v_rec;
  else
    if exists (select 1 from attendance_records where employee_id = v_emp and work_date = v_date) then
      raise exception 'There is already a record for that day. Correct that one instead.' using errcode = '22023';
    end if;
    insert into attendance_records (business_id, employee_id, work_date, clock_in, clock_out, clock_in_source, clock_out_source, status)
    values (v_business, v_emp, v_date, p_clock_in, p_clock_out,
            case when p_clock_in is not null then 'manager' end, case when p_clock_out is not null then 'manager' end,
            case when p_clock_in is null then 'absent' else 'present' end)
    returning * into v_rec;
  end if;

  perform set_config('hwyl.attendance_edit_reason', '', true);
  return v_rec.id;
exception
  when unique_violation then
    raise exception 'That person already has an open shift. Close it first.' using errcode = '23505';
end;
$$;

-- Correction history with the editor's name (owners/managers only)
create or replace function public.attendance_edit_history(p_business uuid, p_from date, p_to date, p_employee uuid default null)
returns table (
  id uuid, attendance_id uuid, employee_id uuid, employee_name text, work_date date, action text,
  old_clock_in timestamptz, old_clock_out timestamptz, new_clock_in timestamptz, new_clock_out timestamptz,
  reason text, edited_by uuid, editor_name text, edited_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_business_manager(p_business) then
    raise exception 'Only the owner or a manager can see attendance corrections.' using errcode = '42501';
  end if;
  return query
    select x.id, x.attendance_id, x.employee_id, e.full_name, x.work_date, x.action,
           x.old_clock_in, x.old_clock_out, x.new_clock_in, x.new_clock_out,
           x.reason, x.edited_by,
           coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.full_name), ''), u.email::text, 'Unknown'),
           x.edited_at
      from attendance_edits x
      join employees e on e.id = x.employee_id
      left join profiles p on p.id = x.edited_by
      left join auth.users u on u.id = x.edited_by
     where x.business_id = p_business
       and x.work_date between p_from and p_to
       and (p_employee is null or x.employee_id = p_employee)
     order by x.edited_at desc
     limit 1000;
end;
$$;

-- ---------------------------------------------------------------------
-- 12. Security: attendance is visible to owners/managers only
-- ---------------------------------------------------------------------
alter table public.attendance_settings enable row level security;
alter table public.attendance_edits    enable row level security;
alter table public.attendance_requests enable row level security;

drop policy if exists "read" on public.attendance_records;
create policy "read" on public.attendance_records for select using (public.is_business_manager(business_id));

drop policy if exists "managers read"   on public.attendance_settings;
drop policy if exists "managers insert" on public.attendance_settings;
drop policy if exists "managers update" on public.attendance_settings;
create policy "managers read"   on public.attendance_settings for select using (public.is_business_manager(business_id));
create policy "managers insert" on public.attendance_settings for insert with check (public.is_business_manager(business_id));
create policy "managers update" on public.attendance_settings for update using (public.is_business_manager(business_id)) with check (public.is_business_manager(business_id));

drop policy if exists "managers read" on public.attendance_edits;
create policy "managers read" on public.attendance_edits for select using (public.is_business_manager(business_id));
-- no insert/update/delete policies: the audit trail is written only by the database itself

grant select, insert, update on public.attendance_settings to authenticated;
grant select on public.attendance_edits to authenticated;
revoke insert, update, delete on public.attendance_edits from authenticated;
revoke all on public.attendance_requests from anon, authenticated;
grant all on public.attendance_settings, public.attendance_edits, public.attendance_requests to service_role;

-- Functions: website-callable vs server-only
revoke all on function public.attendance_clock(uuid, text, text, uuid)   from public, anon, authenticated;
revoke all on function public.staff_login_context(uuid, uuid)            from public, anon, authenticated;
revoke all on function public.attendance_network_check(uuid, text)      from public, anon, authenticated;
grant execute on function public.attendance_network_check(uuid, text)    to service_role;
revoke all on function public.link_staff_login(uuid, uuid, text, uuid)   from public, anon, authenticated;
revoke all on function public.unlink_staff_login(uuid, uuid)             from public, anon, authenticated;
grant execute on function public.attendance_clock(uuid, text, text, uuid)  to service_role;
grant execute on function public.staff_login_context(uuid, uuid)           to service_role;
grant execute on function public.link_staff_login(uuid, uuid, text, uuid)  to service_role;
grant execute on function public.unlink_staff_login(uuid, uuid)            to service_role;

revoke all on function public.my_app_role()       from public, anon;
revoke all on function public.attendance_edit_history(uuid, date, date, uuid) from public, anon;
grant execute on function public.attendance_edit_history(uuid, date, date, uuid) to authenticated;
revoke all on function public.my_staff_profile()  from public, anon;
revoke all on function public.correct_attendance(uuid, uuid, date, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.my_app_role()      to authenticated;
grant execute on function public.my_staff_profile() to authenticated;
grant execute on function public.correct_attendance(uuid, uuid, date, timestamptz, timestamptz, text) to authenticated;

revoke all on function public.attendance_guard()                 from public, anon, authenticated;
revoke all on function public.attendance_audit()                 from public, anon, authenticated;
revoke all on function public.attendance_settings_validate()     from public, anon, authenticated;
revoke all on function public.businesses_block_staff_accounts()  from public, anon, authenticated;
