# Architecture

## The big picture

```
 Your browser (React app on Vercel)
   │  signs in with Supabase Auth
   │  reads/writes data using the public "anon" key
   │  → every request is checked by Row Level Security in the database
   ▼
 Supabase
   ├─ PostgreSQL database ........ all records, views, rollover & finance functions
   ├─ Auth ....................... email + password login
   ├─ Storage (private bucket) ... expense receipt photos/PDFs
   ├─ Edge Functions (Phase 5) ... Loyverse sync — the ONLY place the Loyverse token is used
   └─ pg_cron (Phase 4/5) ........ midnight task rollover, scheduled Loyverse sync
   ▲
   │  HTTPS with your secret token (server side only)
 Loyverse REST API
```

The browser never holds a secret. The anon key is public by design; Row Level Security (RLS) decides what each signed-in person may see or change.

## Security model

- **Business data** (sales, expenses, inventory, operations) belongs to a *business*. A person can access it only if they're in `business_members` for that business. Owners/managers can write; staff can read. Ready for multiple branches later.
- **Personal data** (tasks, goals, habits, reminders, notes) belongs to a *user*. Only that user can see it — not even other members of the business.
- **Sales data is read-only from the website.** Only the server-side Loyverse sync (service role) can write sales, products and sync logs. Nobody can type in fake sales figures.
- **Loyverse token** lives in `loyverse_credentials`: RLS on, no policies, all privileges revoked from website users. Only Edge Functions can read it.
- **Cross-ownership guards:** composite foreign keys (e.g. an occurrence must belong to a task *of the same user*; an expense category must belong to *the same business*) so records can't be attached to someone else's data.
- `hwyl_security_check()` lists every table and whether RLS is on.

## Database map (by module)

| Module | Tables / views |
|---|---|
| Foundation | `profiles`, `businesses`, `business_members`, `business_settings` |
| Loyverse | `loyverse_connections`, `loyverse_credentials` (secret), `loyverse_sync_logs`, `loyverse_raw_records` (audit), `stores`, `payment_types`, `loyverse_inventory_levels`, `loyverse_shifts` |
| Sales | `sales_receipts` (sales and refunds), `sales_line_items`, `sales_payments`, view `sales_refunds`, `product_categories`, `products`, `sales_targets` |
| Expenses | `expense_categories`, `suppliers`, `expenses`, storage bucket `receipts` |
| Inventory | `inventory_items`, `inventory_movements`, `product_recipes`, `recipe_ingredients`, view `inventory_item_status` |
| Operations | `employees`, `employee_schedules`, `attendance_records`, `checklist_templates`, `checklist_template_items`, `operational_tasks`, `operational_incidents`, `maintenance_records`, `daily_operating_status`, `daily_notes` |
| Personal | `personal_tasks`, `task_occurrences`, `task_history`, `personal_goals`, `goal_milestones`, `goal_progress_entries`, view `personal_goal_progress`, `reminders`, `habits`, `habit_logs`, `notification_logs` |

All money is `numeric(12,2)` (unit costs `numeric(12,4)`), never floating point. Every table has `created_at`/`updated_at` where it makes sense.

## Key design decisions

### Duplicate-free task carryover
- `personal_tasks` is the task; `task_occurrences` is one row per scheduled day, **unique on (task, original_due_date)**.
- Carrying over moves *the same row* forward (`active_date` changes; `original_due_date` never does; `carryover_count` goes up). It never copies, so duplicates are impossible at the database level.
- `task_history` is an append-only log (created, carried over, completed, cancelled, missed). The rollover never deletes anything.
- **Missed recurring tasks:** by default a missed *recurring* task (e.g. daily "Exercise") is marked **missed** instead of carried, because tomorrow's occurrence already exists — otherwise you'd see "Exercise" twice. One-off tasks carry over by default. Both behaviours are switchable per person and per task (`profiles.*_missed_behavior`, `personal_tasks.carryover_behavior`).
- The rollover runs in the database on a schedule (pg_cron at 00:01 Manila), not in the browser. A manual "Run rollover now" button calls the same function. It is safe to run any number of times.

### Profit without double-counting
- **COGS** comes from the cost Loyverse records on each sold line (`sales_line_items.cost_total`), frozen at time of sale so old reports don't change when prices change.
- Expense categories have a `pl_class`:
  - `operating` (rent, salaries, utilities…) → operating expenses
  - `cogs_purchase` (beans, milk, ingredients, packaging) → **cash out**, but *not* added to operating expenses in the profit view, because their cost is already counted in COGS when the drink is sold
  - `capital` (equipment) → cash out, not a monthly expense
- Two views will be offered: **accrual** (performance: net sales − COGS − operating expenses, by transaction date) and **cash** (actual money in and out, by payment date; unpaid bills excluded and listed separately).
- If a line has no cost in Loyverse, COGS is reported as *incomplete* — never assumed to be zero.
- Tips are stored separately and are not café revenue. Taxes are stored separately.

### Inventory is never typed in
Stock on hand is the sum of dated movements (opening count, purchases, adjustments, waste, spoilage). Movements are append-only; mistakes are fixed with a new adjustment. **Theoretical** consumption (sales × recipes) is calculated on the fly and never stored as stock. Automatic deduction only happens if you switch on `auto_deduct_inventory`.

### Loyverse sync (Phase 5)
- Every record keyed by its Loyverse ID with unique constraints → repeating a sync updates rather than duplicates (idempotent).
- Raw API payloads kept in `loyverse_raw_records` (only when they change) for audit.
- Sync logs record every run, counts and errors; `last_successful_sync_at` is shown in Settings.
- If no token is configured, the app shows **Not Connected** — never sample data.

## Frontend structure

```
src/
  main.tsx, App.tsx          routes; every page is behind login
  auth/                      Supabase session handling
  business/                  loads your business (creates it on first login)
  layout/                    app shell, top bar (live DB figures), navigation
  cafe/                      the virtual café: isometric drawing kit, avatars,
                             furniture, the scene, live character status
  settings/                  character editor, logo upload, system check
  accountant/                Lito's expense module: list, form, report, recurring,
                             import, suppliers, categories
  assistant/                 Mika: today, tasks, archive, overdue, goals, habits, reminders
  sales/                     Bea: calendar + list views, KPIs, comparisons, trend, products, transactions, targets
  finance/                   Ramon: profit engine hooks, GM page, profit card, shared chart styling
  inventory/                 Tess: stock, purchases/counts/waste, history, usage vs recipes, recipes, settings
  reports/                   the 11 reports: one definition each (definitions.ts), one page to view, CSV and print
  operations/                Jun: today board, schedule, attendance, staff, checklists, incidents, maintenance, daily log
  pages/                     café, settings, module pages
  components/                states, modals, DateRangeCalendar, PeriodPicker, CharacterHeader
  lib/                       Supabase client, ₱ + Manila formatting, character list
supabase/migrations/         SQL files, run in order
api/
  attendance.ts              Vercel Function: staff clock in/out with the trusted client IP; staff login admin
supabase/functions/
  loyverse-sync/index.ts     the server-side Loyverse sync (Edge Function)
```

## The virtual café (Phase 2)

- Drawn entirely in code as SVG from simple 3D boxes (`cafe/iso.tsx`), so all art is original and stays sharp at any size. No game engine or image files.
- Objects are drawn back-to-front (painter's algorithm). Long counters get an explicit draw order so people standing behind them are hidden correctly.
- Characters (`cafe/Avatar.tsx`) are original designs. Skin, hair colour, hairstyle and outfit come from `business_settings.characters`. Each role keeps a signature accessory: badge, glasses, tie, clipboard, apron or tablet.
- Status bubbles (`cafe/useCharacterStatus.ts`) are live database counts: Loyverse connection and last sync, unpaid expenses, low-stock items, open incidents, pending checklist tasks, due personal tasks and unread notifications. A failed query shows "Couldn't check", never a guess.
- Lighting follows Manila time. Idle animations are CSS and switch off for people who've set "reduce motion".
- Every person and object is keyboard-focusable with a text label for screen readers.
- **Walking** (`cafe/walking.ts`): a hand-made network of walkable spots and straight paths, each checked against the furniture so nobody walks through a table, counter or glass wall. Each person has a home spot, an area they may wander into, and a pull back toward home. They walk at about one tile per second, pause for 1.5–10 seconds, show their back when walking away, and stop while hovered or selected. Furniture is built once and only the people are redrawn, so it stays smooth (60 fps in testing). Walking switches off for people who've set "reduce motion".

## The Accountant (Phase 3)

- Expenses for the chosen period are fetched in one query, with category and supplier included. Filtering, totals and paging happen in the browser. A café's volume (hundreds a month) makes this instant. The query is capped at 5,000 rows.
- **Receipts** go to the private `receipts` bucket under `<business_id>/<expense_id>/…`. They are opened with a 2-minute signed link, never a public URL. Deleting an expense also deletes its receipt.
- **Recurring bills:** the first expense marked "Recurring" holds the schedule. Each later payment is a normal expense linked to it by `recurring_parent_id`. The next due date is worked out from the latest payment (month-ends clamp: Jan 31 → Feb 28). Nothing is created automatically.
- **CSV import** checks every row (required columns, known category, valid date and amount). It flags likely duplicates (same date, name and amount already recorded) and tags the whole batch with an `import_batch_id`, so one click undoes it.
- **Monthly report** uses `transaction_date`, the accrual view of when the cost was incurred. The cash view, by `payment_date`, is on Ramon's page (Phase 6).
- Chart colours: maroon = operating, caramel = stock purchase, blue = equipment. All three were checked for colour-blind separation and contrast. Every chart has a table version.
- After any change, the app sends a "data changed" signal, so the top bar and the café's status bubbles refresh straight away.

## The Personal Assistant (Phase 4)

- **Database does the work.** These functions live in `0010_personal_assistant.sql`:
  - `run_task_rollover(user, date)` creates the day's repeating tasks, then carries or marks missed whatever is still open from earlier days, logging each step to `task_history`.
  - `set_task_occurrence_status` completes, reopens or dismisses a task together with its history entry.
  - `reminder_next` works out the next reminder time in Manila, clamping month-ends and leap days.
  - `process_due_reminders` turns due reminders into notifications.
- **Scheduling.** pg_cron runs `run_task_rollover_all()` at 16:01 UTC (00:01 Manila) and `process_due_reminders()` every 5 minutes. The site also calls the per-user versions (`run_my_task_rollover`, `process_my_reminders`). All of them are safe to repeat, so the browser and the server never conflict.
- **No duplicates, guaranteed by the database:** unique `(task_id, original_due_date)` per occurrence, plus a rule that a task has at most one open occurrence per day. The test script that simulates many days (including days the job didn't run) never produced a duplicate.
- **Security.** Everything personal is visible only to its owner (Row Level Security). The admin rollover functions can't be called from the website. The per-user wrappers act only on the signed-in person.
- **Notifications** are rows in `notification_logs` with a `dedupe_key`, so an alert is never raised twice. Browser pop-ups use the standard Notification API and only work while a tab is open. HWYL does not send push notifications.

## Loyverse & Sales (Phase 5)

```
 Website ──(signed-in user)──▶ Edge Function loyverse-sync ──▶ Loyverse API (Bearer token)
 pg_cron every 15 min ──(pg_net + secret header)──┘      │
 Loyverse webhook (secret in URL) ───────────────────────┘      ▼
                                       ingest_loyverse_receipts()  (one transaction per page)
                                       ingest_loyverse_catalog()   (stores, payment types, categories, items, stock, shifts)
```

- **Token security:** the token lives in `loyverse_credentials`, which has no browser access at all. Only the Edge Function reads it, using the server's database connection. No action ever returns it.
- **Idempotent:** receipts are upserted on `(business_id, receipt_number)`. Line items and payments are replaced as a set inside the same transaction, and a raw copy is stored whenever a receipt's content changes (`loyverse_raw_records`, md5-deduplicated).
- **Incremental and resumable:**
  - The first sync pages through `created_at_min = history start`, 250 receipts per page. It stops before Supabase's time limit and saves Loyverse's cursor, so the next run (manual or the 15-minute job) continues where it stopped.
  - After that, each sync asks for receipts updated since the last run (minus a 10-minute overlap), which catches refunds and cancellations of any age.
  - It also re-checks the last 48 hours by sale time, which catches POS devices that uploaded late after being offline.
- **Concurrency:** `sync_started_at` acts as a 3-minute lock, so two syncs never run at once. Loyverse rate limits (429) and server errors are retried with back-off.
- **Errors:** an invalid token puts the connection in "error". Every run is logged in `loyverse_sync_logs`, and owners get a notification at most once a day.
- **Reports** are SQL functions (`sales_summary`, `sales_timeseries`, `sales_by_product`, `sales_by_category`, `sales_by_payment`, `sales_by_hour`) that read through Row Level Security:
  - Net sales = gross − discounts − refunds.
  - Taxes and tips are reported separately.
  - Cancelled receipts are excluded.
  - Days are counted in Manila time.
  - Cost of goods uses Loyverse's `cost_total` captured on each line, so later price changes never alter history. Lines with no cost are counted and flagged.
- **Tested here:**
  - The SQL ran against a real PostgreSQL database with Loyverse-format receipts. Totals were checked by hand.
  - The Edge Function ran against the real database and a simulated Loyverse API: a 600-receipt import resumed in chunks, then repeat syncs, a refund, a late upload, a rate limit, a revoked token, the scheduled call, a webhook and disconnect.

## Profit, Inventory & Operations (Phase 6)

**One profit engine.** `financial_summary`, `financial_timeseries` and `daily_overview` (file 0014) are the only place profit is calculated. Bea's profit card, Bea's calendar, Ramon's page and the top bar all call them, so the figures always agree.

- **Accrual (profit):**
  - Net sales come from Loyverse.
  - Cost of goods is Loyverse's `cost_total` per line.
  - Gross profit = net sales − cost of goods.
  - Operating expenses are the expenses whose category is `operating`, dated by `transaction_date`.
  - Operating profit = gross profit − operating expenses.
  - Net profit is shown as equal to operating profit, labelled "before tax", because tax, interest and depreciation aren't tracked.
- **No double counting:**
  - `cogs_purchase` expenses (stock bought) are cash out but are not subtracted from profit; their cost reaches profit as cost of goods when sold.
  - `capital` (equipment) is never an expense in profit.
- **Missing data:**
  - Cost of goods with no item costs → `null` ("Not enough data").
  - Some items without cost → "estimated".
  - No expenses recorded → a warning, and the top bar shows "Not enough data".
- **Cash:**
  - Cash in = payments received minus refunds paid, by sale day. Tips are noted as included.
  - Cash out = expenses with `payment_status = paid`, by `payment_date`.

**Sales calendar.** `DateRangeCalendar` supports:

- pointer drag, using pointer capture with `touch-action: none`, which also works with a finger on phones
- clicking a single day, Shift+click to extend a selection, the week buttons, and the month title
- the keyboard: Enter or Space selects

The range it sets is the single source for every report on Bea's page, and so is the comparison range.

**Inventory:**

- Stock = the sum of `inventory_movements`, which is append-only: there is no update or delete policy.
- `record_inventory_purchase` adds a purchase movement and, only if asked, a linked `cogs_purchase` expense in the same transaction.
- `record_stock_count` stores the difference between the counted and the recorded stock.
- `theoretical_usage` is recipes × units sold, shown next to recorded movements and never applied to stock.
- Automatic deduction is a trigger on `sales_line_items`. It runs only when `business_settings.auto_deduct_inventory` is on, and only for sales after `auto_deduct_since`. Re-syncing a receipt replaces its deductions instead of adding to them.
- The low-stock trigger sends one notification per item per day.

**Operations:**

- `ensure_operational_tasks` copies the active checklist templates into the day's `operational_tasks`, at most once per template item per day.
- The Today board calls it for today and for future days only, so past days are never filled in after the fact.
- `operations_daily_summary` feeds the board.
- The café status a manager sets for the day overrides the opening hours in the top bar.

## Reports & notifications (Phase 7)

- **One definition per report** (`src/reports/definitions.ts`): each one sets its default period and loads its numbers. Every report returns the same shape: summary figures, tables and notes. The Reports page draws any report, downloads each table as CSV, and prints it.
- **No second set of sums.** Reports call the same SQL functions as the dashboards:
  - `sales_*` for sales
  - `financial_summary` / `financial_timeseries` for profit and cash
  - `inventory_item_status` for stock
  - the RLS-protected personal tables for tasks and goals
- **Product performance** (`product_performance`, file 0015) counts sold lines without a Loyverse cost, using the same rule as the profit engine. Those products show "Not enough data" instead of a 100% margin.
- **CSV:**
  - Numbers are raw (no ₱ sign, no thousands separators).
  - Dates are ISO (YYYY-MM-DD).
  - Months are written "Jan 2026".
  - The file starts with a UTF-8 BOM so Excel shows ₱ and ñ correctly.
  - Missing profit is written as "Not enough data".
- **Printing:** a print stylesheet hides the app shell, and each report adds a header (business, period, time generated in Manila time, currency). The browser's *Save as PDF* makes the PDF, so no PDF library is needed.
- **Notification preferences** are enforced in the database. A `BEFORE INSERT` trigger on `notification_logs` drops alerts whose type is switched off in `business_settings.notification_preferences`. This covers every producer: the low-stock trigger, the Loyverse Edge Function, reminders and the unpaid-bill job.
- **Unpaid bills:** `notify_unpaid_expenses()` runs from pg_cron every Monday at 09:07 Manila (`hwyl-unpaid-bills`). It sends one alert per owner or manager per ISO week, deduplicated with `dedupe_key`.

## Staff attendance

- **Who sees what:**
  - Staff logins are `auth.users` linked one-to-one to `employees.user_id`, through a unique index.
  - They are **not** `business_members`, so every existing RLS policy keeps them away from business data.
  - `my_app_role()` routes them to `/staff`. `my_staff_profile()` is their only read path (their own record only).
  - A trigger on `businesses` stops a staff login from creating its own business through `bootstrap_business()`.
- **Clock events are server-only:**
  - The browser calls `/api/attendance`, a Vercel Function, with the user's access token.
  - The function verifies the token with Supabase Auth, then calls `attendance_clock(p_user, p_action, p_ip, p_request_id)` with the service-role key.
  - That SQL function is revoked from `anon` and `authenticated`, so the network check can't be bypassed.
  - It locks the employee row and enforces:
    - one open shift, also backed by a partial unique index
    - no clock-out without an open shift
    - at least 1 minute and at most 24 hours per shift
    - one record per day
  - It deduplicates retries with `attendance_requests(request_id)`.
- **Trusted IP:**
  - `trustedClientIp()` accepts `x-forwarded-for` only when `VERCEL=1` and `x-vercel-id` is present.
  - The header must hold a single valid IP and agree with `x-vercel-forwarded-for`.
  - Anything else gives `null` (unknown), and the SQL denies the action when the restriction is on.
  - Request bodies never carry an IP.
- **Allowlist:**
  - `attendance_settings.allowed_networks` is `cidr[]`. Postgres validates the syntax, and a trigger refuses private, loopback and CGNAT ranges, plus anything wider than /16 (IPv4) or /32 (IPv6).
  - The CHECK constraint requires at least one network while the restriction is on.
  - Only managers can read or write it; staff learn only `restricted: true/false`.
- **Corrections:**
  - A BEFORE UPDATE/DELETE trigger refuses any change to an already-recorded time unless the transaction-local setting `hwyl.attendance_edit_reason` is set. Only `correct_attendance()` sets it, after `is_business_manager()` and input validation.
  - An AFTER trigger writes `attendance_edits`: old and new times, editor (`auth.uid()`), reason, and timestamp.
  - `attendance_edits` has no write policies for users, so it is append-only from the app. Managers read it through `attendance_edit_history()`, which adds the editor's name.
  - Filling an empty time is not a correction, so normal clock-out and Jun's board are unaffected.
- **Staff logins** are managed by `/api/attendance` with the Auth admin API: create (email confirmed, no email sent), reset password, and remove (unlink, then delete the auth user).
  - The server checks permission with `staff_login_context(p_employee, p_actor)`, which requires owner or manager.
  - If linking fails, the newly created auth user is deleted again.
- **Tests:**
  - `sqltest/test_attendance.sql`: 64 database checks.
  - `fntest/attendance.test.mts`: 34 checks of the function against the real SQL.
  - `e2e/run8.py`: browser test, with a simulated Vercel edge.


## Cafe Manager role & payroll (0017)

**Roles.** The full matrix is in `docs/PERMISSIONS.md`.
- Admin is `owner` or `manager`.
- Cafe Manager is `cafe_manager`.
  - `is_business_member()` no longer includes them, so every older policy shuts them out by default.
  - Their access comes only from the explicit "cafe manager: …" policies.
- The app mirrors this in `src/lib/permissions.ts`:
  - `usePerms()`
  - `<Allowed>` in `App.tsx`
  - tab and button gating
  - locked characters in the café

**Expenses.**
- Cafe Managers can:
  - insert expenses (`created_by = auth.uid()`)
  - read their own
  - update their own
- `expenses_lock_fields` (BEFORE UPDATE, security invoker) refuses any change other than `amount` from a non-Admin app user.
- `expenses_audit` (AFTER UPDATE/DELETE) writes `expense_audit`:
  - `{field:{old,new}}`
  - a full snapshot on delete
  - who, their role, when
- Only Admins can read it, through `expense_change_history()`.
- Only Admins can delete.

**Inventory.**
- Cafe Managers can insert items.
- They can insert movements only of type `purchase` / `opening` with a positive quantity.
- There's no update or delete policy for them.
- `record_inventory_purchase` therefore records the purchase, but doesn't change the item's default cost or supplier for them (RLS skips that update).

**Payroll (Admin only).** Every table has RLS limited to `is_business_manager()`, and every function checks it.

Tables:
- `payroll_settings`:
  - pay period
  - tolerance
  - overtime multiplier
  - optional unpaid break plus minimum shift length
  - all null until the Admin decides
- `pay_rates`:
  - effective-dated
  - `pay_rates_keep_history` blocks editing or deleting a rate that has already started
- `payroll_adjustments`: one row per deviation, with:
  - a snapshot of the clock times, schedule and tolerance used
  - status pending / approved / rejected / superseded
  - `decided_by`, `decided_at` and `decision_reason` (required when decided)

Functions:
- `refresh_payroll_adjustments()` flags early/late in and out beyond the tolerance, plus unscheduled shifts.
  - If the attendance times change later, the old item becomes `superseded` and a new pending one is created.
  - "Reopen" also supersedes, so the decision stays as history.
- `payroll_preview()` returns one row per attendance day.
  - It pays scheduled minutes, minus the break if configured.
  - Approved overtime is added at the multiplier; approved undertime is subtracted.
  - `amount` is null ("Not enough data") when there's no rate, no clock-out or no settings.
  - `issues[]` explains why.
- Nothing pays anyone and nothing connects to a payment provider.

**Team logins.**
- `api/team.ts` (Vercel Function, service key server-side) verifies the caller's token and calls `team_admin_business()`.
- Only then does it create, reset or remove a Cafe Manager through Supabase Auth admin. `add_cafe_manager` and `remove_cafe_manager` are service-role only.
- `team_members()` lists the team for Admins.


## Estimated costs for past sales (0018)

Loyverse stamps each receipt line's `cost_total` at the moment of sale. Sales made before costs were entered keep 0.

**Storage.** `sales_cost_estimates` holds one row per line:
- `unit_cost`: the product's current cost
- `cost_total`
- `estimated_by` and `estimated_at`

Admins write rows only through `estimate_missing_costs(p_business, p_from, p_to, p_apply)` (preview when `p_apply` is false) and `clear_cost_estimates()`. The browser has no write grants.

**The cost rule.** Every report uses `line_cost(recorded, estimate)`: the recorded Loyverse cost if it's non-zero, otherwise the estimate, otherwise unknown. Reports that use it:
- `sales_summary`, which adds `lines_estimated` and `cogs_estimated`
- `sales_by_product`
- `financial_summary`, which adds `cogs.estimated_lines` and `cogs.estimated_amount`, and sets `profit.estimated` true
- `financial_timeseries`, which adds `cogs_estimated_lines`
- `product_performance`, which adds `lines_estimated`

**Re-sent receipts.** Re-ingesting a receipt rebuilds its lines, so its estimate is dropped by the cascade and the line shows as missing again.
