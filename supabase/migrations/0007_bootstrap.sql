-- =====================================================================
-- Migration 0007: First-time setup
-- Run SEVENTH (last for Phase 1).
--
-- bootstrap_business() is called by the website the first time you log
-- in. It creates HWYL Community Cafe, makes you its owner, and adds the
-- default expense categories and checklists. Calling it again is safe:
-- it simply returns your existing business.
-- No sales, expense or inventory figures are created.
-- =====================================================================

create or replace function public.bootstrap_business(p_name text default 'HWYL Community Cafe')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user     uuid := auth.uid();
  v_business uuid;
  v_tpl      uuid;
begin
  if v_user is null then
    raise exception 'You must be signed in.';
  end if;

  -- Serialize per user so two browser tabs can't create two businesses
  perform pg_advisory_xact_lock(hashtext('bootstrap:' || v_user::text));

  select business_id into v_business
  from business_members where user_id = v_user
  order by created_at limit 1;

  if v_business is not null then
    return v_business;
  end if;

  insert into businesses (name, currency, timezone, created_by)
  values (coalesce(nullif(trim(p_name), ''), 'HWYL Community Cafe'), 'PHP', 'Asia/Manila', v_user)
  returning id into v_business;

  insert into business_members (business_id, user_id, role) values (v_business, v_user, 'owner');

  insert into business_settings (business_id, characters) values (v_business, '{
    "sales":      {"name": "Bea",   "title": "Sales Manager",       "palette": "maroon"},
    "accountant": {"name": "Lito",  "title": "Accountant",          "palette": "sepia"},
    "gm":         {"name": "Ramon", "title": "General Manager",     "palette": "brown"},
    "inventory":  {"name": "Tess",  "title": "Inventory Manager",   "palette": "olive"},
    "operations": {"name": "Jun",   "title": "Operations Manager",  "palette": "rust"},
    "assistant":  {"name": "Mika",  "title": "Personal Assistant",  "palette": "cream"}
  }'::jsonb);

  insert into loyverse_connections (business_id, status) values (v_business, 'not_connected');

  insert into expense_categories (business_id, name, pl_class, is_system, sort_order) values
    (v_business, 'Rent',              'operating',     true,  10),
    (v_business, 'Electricity',       'operating',     true,  20),
    (v_business, 'Water',             'operating',     true,  30),
    (v_business, 'Internet',          'operating',     true,  40),
    (v_business, 'Salaries',          'operating',     true,  50),
    (v_business, 'Payroll',           'operating',     true,  60),
    (v_business, 'Ingredients',       'cogs_purchase', true,  70),
    (v_business, 'Coffee beans',      'cogs_purchase', true,  80),
    (v_business, 'Milk and dairy',    'cogs_purchase', true,  90),
    (v_business, 'Packaging',         'cogs_purchase', true, 100),
    (v_business, 'Cleaning supplies', 'operating',     true, 110),
    (v_business, 'Maintenance',       'operating',     true, 120),
    (v_business, 'Equipment',         'capital',       true, 130),
    (v_business, 'Marketing',         'operating',     true, 140),
    (v_business, 'Transportation',    'operating',     true, 150),
    (v_business, 'Miscellaneous',     'operating',     true, 160);

  -- Starter checklists (fully editable later)
  insert into checklist_templates (business_id, name, checklist_type, sort_order)
  values (v_business, 'Opening checklist', 'opening', 10) returning id into v_tpl;
  insert into checklist_template_items (business_id, template_id, title, sort_order) values
    (v_business, v_tpl, 'Turn on espresso machine and grinders', 10),
    (v_business, v_tpl, 'Check milk, beans and ice levels', 20),
    (v_business, v_tpl, 'Count opening cash float', 30),
    (v_business, v_tpl, 'Wipe tables and set up outdoor area', 40),
    (v_business, v_tpl, 'Open POS and confirm Loyverse is online', 50);

  insert into checklist_templates (business_id, name, checklist_type, sort_order)
  values (v_business, 'Closing checklist', 'closing', 20) returning id into v_tpl;
  insert into checklist_template_items (business_id, template_id, title, sort_order) values
    (v_business, v_tpl, 'Close POS shift and count cash', 10),
    (v_business, v_tpl, 'Backflush and clean espresso machine', 20),
    (v_business, v_tpl, 'Store perishables and record waste', 30),
    (v_business, v_tpl, 'Take out trash', 40),
    (v_business, v_tpl, 'Lock doors and turn off equipment', 50);

  insert into checklist_templates (business_id, name, checklist_type, sort_order)
  values (v_business, 'Cleaning checklist', 'cleaning', 30) returning id into v_tpl;
  insert into checklist_template_items (business_id, template_id, title, sort_order) values
    (v_business, v_tpl, 'Sanitize prep counters', 10),
    (v_business, v_tpl, 'Clean restroom', 20),
    (v_business, v_tpl, 'Mop floors', 30),
    (v_business, v_tpl, 'Clean refrigerator handles and shelves', 40);

  return v_business;
end;
$$;

revoke all on function public.bootstrap_business(text) from public, anon;
grant execute on function public.bootstrap_business(text) to authenticated;

-- A quick self-check you can run any time: lists the app's tables and
-- confirms Row Level Security is switched on for every one of them.
create or replace function public.hwyl_security_check()
returns table (table_name text, rls_enabled boolean)
language sql
stable
security definer
set search_path = public
as $$
  select c.relname::text, c.relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
  order by c.relrowsecurity, c.relname
$$;
revoke all on function public.hwyl_security_check() from public, anon, authenticated;
