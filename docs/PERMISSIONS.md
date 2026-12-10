# HWYL permission matrix

Enforced in the **database** (row-level security, triggers, function checks), in the
**server** (`/api/attendance`, `/api/team`) and mirrored in the **app** (`src/lib/permissions.ts`).
Hiding a button is never the protection: calling the API directly gives the same answer.

| Role | Who | How it's stored |
|---|---|---|
| **Admin** | Owner, or a "manager" login | `business_members.role` = `owner` / `manager` |
| **Cafe Manager** | A day-to-day manager without money access | `business_members.role` = `cafe_manager` |
| **Staff** | Attendance-only phone login | `employees.user_id` (not a business member) |

| Area | Admin | Cafe Manager | Staff |
|---|---|---|---|
| Virtual café | ✅ | ✅ (only Lito, Tess and Jun open) | – |
| Sales, Loyverse, targets | ✅ | ❌ | ❌ |
| Business overview (profit, cash) | ✅ | ❌ | ❌ |
| Reports and their CSV/PDF exports | ✅ | ❌ | ❌ |
| **Expenses: view** | All | **Only ones they entered** | ❌ |
| **Expenses: add** (same form, incl. receipt photo) | ✅ | ✅ (vendor typed; can't create supplier records) | ❌ |
| **Expenses: change after creation** | Any field | **Only the amount, only their own** | ❌ |
| **Expenses: delete** | ✅ | ❌ | ❌ |
| Expense categories, suppliers, recurring bills, CSV import | ✅ | View categories and suppliers only | ❌ |
| Expense change history (who changed what) | ✅ | ❌ | ❌ |
| **Inventory: view items and stock levels** | ✅ | ✅ | ❌ |
| **Inventory: add items, starting stock, purchases** | ✅ | ✅ | ❌ |
| Inventory: edit items, waste/spoilage/usage/adjust, shelf counts, delete | ✅ | ❌ (nothing that changes or lowers existing data) | ❌ |
| Recipes, usage vs recipes, auto-deduct setting, Loyverse stock | ✅ | ❌ | ❌ |
| **Attendance: view records (dates/staff filters)** | ✅ | ✅ | Own only (`/staff`) |
| Attendance: correct times (reason + audit) | ✅ | ❌ | ❌ |
| Attendance correction history | ✅ | ❌ | ❌ |
| Café-only attendance setting | ✅ | ❌ | ❌ |
| Clock in / out on own phone | – | – | ✅ (café network rule if on) |
| Today board, schedule editing, checklists, incidents, maintenance, staff records | ✅ | ❌ | ❌ |
| **Payroll: rates, settings, approvals, preview, CSV** | ✅ | ❌ (not even the hourly rate) | ❌ |
| Settings: café, characters, Loyverse, notifications, team | ✅ | ❌ | ❌ |
| Personal assistant (their own tasks, goals, habits) | ✅ | ✅ (own data only) | ❌ |
| Team: create/remove Cafe Manager logins | ✅ | ❌ | ❌ |

## Where each rule lives

- **Database:** `0017_cafe_manager_payroll.sql`
  - `is_business_member()` excludes Cafe Managers. They get only the "cafe manager: …" policies.
  - `expenses_lock_fields` refuses any change other than the amount from a non-Admin.
  - `expenses_audit` logs every expense change and deletion.
  - Payroll tables and functions check `is_business_manager()`, which means Admin.
- **Attendance and staff:** `0016_staff_attendance.sql`.
- **Server:** `api/team.ts` creates and removes Cafe Manager logins, Admin only. `api/attendance.ts` handles staff clock in/out and staff logins.
- **App:** `src/lib/permissions.ts` decides which pages, tabs and buttons appear. That's only for convenience: the database refuses the same things.
