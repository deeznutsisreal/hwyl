# HWYL Life & Business Simulator — development instructions

These are the standing rules for anyone (human or AI) developing this project.
The full product brief is in `docs/REQUIREMENTS.md`; how the system fits together is in `docs/ARCHITECTURE.md`.

## The owner
- Not an experienced developer. Every change ships with step-by-step instructions: which SQL file to run in the Supabase SQL Editor, what to upload to GitHub, and how to check that it works. Explain errors in plain language.
- Build in phases. Test each phase (SQL against a real PostgreSQL, the UI in a browser) before handing it over.

## Non-negotiables
- **Real data only.** Never show invented, sample or hard-coded figures as if they were records. When there's no data, show an empty state ("Not enough data", "Not connected"). Demo data only in a clearly labelled demo mode.
- **Never fabricate a successful connection.** If an external credential is missing, build the integration and show "Not Connected".
- **Secrets never reach the browser.** The Loyverse token lives only in `loyverse_credentials` (no browser access) and is used only by the `loyverse-sync` Edge Function.
- **Row Level Security on every table.** Business data is visible to members of that business; personal data only to its owner. New tables must enable RLS and add policies in the same migration.
- **Asia/Manila** for every date boundary ("today", business dates, reports, schedules). **PHP (₱)**, stored as `numeric`, never floats.
- **Financial rules** (keep them identical everywhere — use the shared SQL functions, never recompute in the browser):
  - Gross sales = before discounts and refunds. Net sales = gross − discounts − refunds.
  - Gross profit = net sales − COGS. Operating profit = gross profit − operating expenses.
  - COGS comes from the cost captured on each sold line (Loyverse `cost_total`). Stock-purchase expenses (`pl_class = cogs_purchase`) are cash out but are **not** added again as operating expenses. Equipment (`capital`) is cash out, not a monthly expense.
  - Cash flow uses actual money movements (payments received; expenses by `payment_date`). Unpaid expenses are shown separately.
  - Taxes and tips are reported separately; tips are not café revenue. Cancelled receipts are excluded.
  - Incomplete source data is labelled "incomplete"/"estimated"; unavailable values say "Not enough data", never 0.
- **Inventory**: stock on hand is the sum of movements (append-only). Theoretical usage from recipes is never stored as stock. Automatic deduction only when the owner switches it on.
- **Task carryover**: one occurrence row per task per day, moved forward (never copied); history is never deleted by the rollover.
- **Idempotent syncs and jobs**: everything scheduled must be safe to run twice.

## Conventions
- Migrations: `supabase/migrations/NNNN_name.sql`, numbered, safe to re-run (`if not exists`, `create or replace`, `on conflict`).
- Frontend: React + TypeScript + Tailwind v4 (`@utility` classes in `src/index.css`), Recharts, Framer Motion. Each character's module lives in its own folder (`accountant/`, `assistant/`, `sales/`, `gm/`, `inventory/`, `operations/`) and is lazy-loaded.
- After any data change call `emitDataChanged()` so the top bar, café status bubbles and open dashboards refresh.
- Charts follow the dataviz rules: validated palette, one axis, legend for ≥2 series, text in ink colours, a table view available.
- Original artwork only — no Sims assets, characters or logos.

## Additional requirement: interactive sales calendar (added Dec 2026)

Enhance the Sales Manager module with a fully interactive calendar-based reporting interface.

Provide two viewing modes:
1. Calendar View.
2. List View.

Calendar View requirements:

- Display a monthly calendar.
- Show an indicator on dates with recorded sales.
- Display a daily sales summary when hovering over or selecting a date.
- Allow users to click a specific date to open its detailed sales report.
- Support drag-to-select date ranges.
- Allow users to select a start date and drag to an end date.
- Highlight the entire selected range.
- Automatically generate consolidated reports for the selected period.
- Allow navigation between months and years.

Include quick filters:
- Today.
- Yesterday.
- This Week.
- Last Week.
- This Month.
- Last Month.
- Custom Range.

The report should display:
- Gross sales.
- Discounts.
- Refunds.
- Net sales.
- Number of transactions.
- Average transaction value.
- Cost of goods sold, when available.
- Expenses.
- Gross profit.
- Operating profit.
- Profit margin.

Include a comparison feature to compare two different date ranges.

Example:
December 1–8 versus November 23–30.

The calendar must use actual dates and records from Supabase, with Loyverse providing the source sales transactions.

Implement date filtering efficiently using database queries and indexes.

Use Asia/Manila timezone consistently.

Ensure that drag-to-select works on desktop and that touch-based date range selection works on mobile.

Do not use fabricated sales data. Display empty states when no transactions exist.

The selected date range must filter all relevant reports on the page, not just the calendar.

## Attendance rules (do not weaken)
- Staff logins are never business members; they reach only `/staff`, `my_staff_profile()` and `/api/attendance`.
- Staff clock events go only through `/api/attendance` → `attendance_clock()` (service role). Never expose clock writes to the browser.
- The client IP comes only from Vercel's edge headers, read in `api/attendance.ts`. Never read an IP from the request body, the client, or an untrusted header. If it's unknown, it's unknown: deny when the restriction is on.
- Recorded times change only through `correct_attendance()`, with a reason, and are audited in `attendance_edits`. Never add an update path that bypasses it.
- `SUPABASE_SERVICE_ROLE_KEY` lives only in server environments. Never use a `VITE_` name for it.
- Store timestamps as timestamptz (UTC); display them in Asia/Manila.

## Cafe Manager & payroll rules (do not weaken)
- Every permission is enforced in the database (RLS, triggers, function checks) or in `/api/*`. `src/lib/permissions.ts` only decides what's shown, and must match `docs/PERMISSIONS.md`.
- Don't add `cafe_manager` to `is_business_member()`. Give Cafe Managers new access only through explicit, narrow policies.
- Cafe Managers never see payroll, pay rates, sales, profit or reports. They never delete, and never lower existing stock or expense data. They may change only the amount, only on expenses they created.
- Every expense update or delete is audited (`expense_audit`). Don't add a path that skips the trigger.
- Payroll is a preview. Never pay automatically, connect to a payment provider, treat early or late time as paid overtime, or deduct undertime, without an Admin approval that has a reason.
- Don't assume break, tolerance or overtime rules: they come from `payroll_settings`, set by the Admin. A rate that has started is never edited; add a new effective-dated rate instead.

## Estimated costs (do not weaken)
- Never write estimates into `sales_line_items.cost_total`; that column is Loyverse's record. Estimates live only in `sales_cost_estimates`.
- A recorded Loyverse cost always wins. Any figure that includes an estimate must be shown as "estimated".
