# HWYL Life & Business Simulator

A Sims-inspired café world for **HWYL Community Cafe**: click a character to open a real, database-connected dashboard for sales, expenses, profit, inventory, operations or your personal life.

**Built with:** React + TypeScript, Tailwind CSS, Framer Motion, Supabase (database, login, security), Vercel (hosting). Currency ₱ PHP, timezone Asia/Manila.

---

## Where we are: all 7 phases built

| Phase | What gets built | Status |
|---|---|---|
| 1 | Project, login, full database + security, app shell, top bar, settings | ✅ done |
| 2 | The playable 2.5D café scene with the six animated characters | ✅ done |
| 3 | Accountant: expenses, receipts, CSV import/export | ✅ done |
| 4 | Personal Assistant: tasks with midnight carryover, goals, habits, reminders | ✅ done |
| 5 | Loyverse connection + Sales Manager dashboard | ✅ done |
| 6 | Sales calendar, General Manager (profit & cash flow), Inventory, Operations | ✅ done |
| 7 | Reports and exports, notification settings, polish | ✅ done |
| + | Staff attendance; Cafe Manager role & payroll; estimated costs for past sales | **✅ done: latest update** |

See `docs/ARCHITECTURE.md` for how everything fits together.

---

# Update: Fill missing costs for past sales (about 5 minutes)

Loyverse saves an item's cost on each receipt at the moment of the sale. Sales made before you entered costs have no cost, so their profit showed "Not enough data". This update lets you **estimate** those costs from each item's current cost.

1. **Run the SQL:** Supabase → SQL Editor → New query. Paste all of `supabase/migrations/0018_estimated_costs.sql` and click **Run**.
2. **Upload the code to GitHub:** drag in the `src` folder, then `README.md`, `CLAUDE.md` and the `docs` folder, and click Commit. Vercel redeploys by itself.
3. **Wait for one Loyverse sync after you've added costs.** It runs automatically, or use "Sync now" on Bea's page. This brings the new costs into HWYL.
4. **Fill the costs:**
   - Open **Reports → Fill missing costs for past sales**. Choose the dates (for example Dec 1 to yesterday), then tap **Check these dates**.
   - The check shows how many items sold can be estimated, plus any items that still have no cost in Loyverse.
   - Tap **Estimate**.

What to expect:

- Profit for those days appears, marked **"estimated"**.
- Loyverse's own numbers are never changed, and a real Loyverse cost always wins over an estimate.
- You can remove estimates any time from the same card.
- **Settings → System check** should show "Estimated costs (file 0018): Ready".

---

# Update: Cafe Manager role & payroll (about 15 minutes)

What's new:

- **Cafe Manager login.** A new role for a day-to-day manager. They can:
  - see stock levels
  - add new items and deliveries
  - add expenses, and fix the amount on expenses they entered
  - view attendance

  They can't see sales, profit, payroll, pay rates or reports, and they can't delete anything. The full list is in `docs/PERMISSIONS.md`.
- **Payroll preview (Admin only)** in Jun → **Payroll**. It's worked out from attendance and schedules:
  - Early or late clock-ins and clock-outs wait for your **Approve / Reject**, and you give a reason each time.
  - Nothing is paid or deducted automatically.
- **Hourly pay rates with start dates** in Jun → Staff → (person) → Pay rate. Old rates are kept as history.
- **Expense change history** in Lito → **Change history**. It shows who changed or deleted an expense, when, and the old and new values.
- Better text wrapping on small phones.

## 1. Run one new SQL file in Supabase

Open Supabase → **SQL Editor** → **New query**. Paste in the whole of `supabase/migrations/0017_cafe_manager_payroll.sql`, then click **Run**. You should see "Success. No rows returned".

This file changes nothing in your existing sales, expenses, stock or attendance. It adds the new role, payroll tables and audit trail, and it tightens security.

## 2. Upload the code to GitHub

Upload the changed folders the same way as before:

- `src`
- `api`
- `docs`
- `README.md`
- `CLAUDE.md`

**`api` now has a new file, `team.ts`.** Make sure it's uploaded, because it's what creates Cafe Manager logins.

There are **no new Vercel settings**: it uses the same `SUPABASE_SERVICE_ROLE_KEY` you already added.

## 3. Set up payroll (Admin)

1. Open Jun → **Payroll**. The **Payroll settings** card asks for your café's own rules. HWYL doesn't assume any of these:
   - **How often you pay:** twice a month, weekly or monthly.
   - **Grace period (minutes):** clocking in or out within this many minutes of the schedule is ignored, and the shift is paid as scheduled. Anything more goes to you for approval. *A common starting point is 10–15 minutes.*
   - **Overtime pay rate:** for example 1 (normal rate) or 1.25 (125%). It only applies to overtime you approve. If you're unsure what you're required to pay, check with your accountant.
   - **Unpaid break:** leave it blank if breaks are paid. HWYL doesn't record breaks, so nothing is deducted unless you set this.
2. Open Jun → **Staff**, tap each person, and add their **hourly rate** and the date it starts.
3. Back in **Payroll**, pick the pay period:
   - Approve or reject each flagged item, giving a reason.
   - While anything is waiting, or someone has no rate or no clock-out, the page says **"This payroll is incomplete"**.
   - **CSV** downloads the preview for your records. It's not a payment.

How the hours are counted:

- **A shift with a schedule** is paid the scheduled hours. Approved overtime is added (at the overtime rate) and approved undertime is taken off.
- **A shift with no schedule** is paid only after you approve it.
- **A day with no clock-out** shows "Not enough data" until you correct it in Attendance.

## 4. Create a Cafe Manager login (Admin)

Go to **Settings → Team logins**. Enter their email and a starting password (8 or more characters), then tap **Add Cafe Manager**. Give them the details in person. They sign in on the normal login page.

You can set a new password or remove them from the same place. Expenses and stock they recorded stay when you remove them.

## 5. Check it

- **Settings → System check** should show "Cafe Manager role & payroll (file 0017): Ready".
- Sign in as the Cafe Manager, in a private browser window. Check that:
  - Sales, Reports and Settings are missing
  - Jun shows only Attendance
  - Lito shows only their own expenses, with no delete button

---

# Update: Staff attendance (about 15 minutes)

What's new:

- **Staff clock in and out on their own phones** at `https://YOUR-SITE/staff`. They see only their own attendance, never sales or money.
- **Optional café-only rule:** staff can clock in or out only while on the café's internet connection.
- **Owners and managers can correct times.** A reason is required, and every change is kept: old time, new time, who, why, and when.
- **Better phone layouts** across the app.

## 1. Run the SQL

Supabase → **SQL Editor** → **New query** → paste all of `supabase/migrations/0016_staff_attendance.sql` → **Run**. It's safe to run twice.

It doesn't change existing attendance times. From now on, though, a recorded time can only be changed through **Correct times** (with a reason). Attendance is also now visible to owners and managers only.

## 2. Give the attendance server its key (Vercel)

Clocking in runs on a small server function, `/api/attendance`, that lives in your Vercel project. It needs one secret.

1. In Supabase, open **Project Settings → API Keys** and copy the **`service_role`** key (on the *Legacy API keys* tab) or a **Secret key** (`sb_secret_…`).
2. In Vercel, open your project → **Settings → Environment Variables** → **Add**:
   - **Name:** `SUPABASE_SERVICE_ROLE_KEY`, exactly. Do **not** add `VITE_` or `NEXT_PUBLIC_` in front: those prefixes would publish the key to every browser.
   - **Value:** the key you copied.
   - **Environments:** Production (add Preview too if you test on preview links).
   - Tick **Sensitive** if Vercel offers it.
3. **Redeploy:** Deployments → ⋯ → Redeploy.

This key can do anything in your database, so keep it secret. Never paste it into chat, GitHub, or a `VITE_` variable.

## 3. Upload the code

Upload the contents of the unzipped `hwyl` folder to GitHub as before. It includes a **new `api` folder**: make sure it lands at the top level, next to `src` and `supabase`.

## 4. Check it

1. **Settings → System check** → *Staff attendance (file 0016)* says **Ready**.
2. **Jun → Staff** → open a person → **Attendance login** → enter a login email and a starting password → **Create login**.
   - No email is sent; give them the password in person.
   - Passwords are stored by Supabase Auth in hashed form, never as plain text.
3. On a phone, open `https://YOUR-SITE/staff`, sign in as that person, and tap **Clock in**. You should see "You're clocked in at …".
4. **Jun → Attendance** shows the record, with filters for dates and staff. **Correct times** asks for a reason; the change then appears under **Correction history**.

If step 3 says *"Attendance isn't set up on the server yet"*, the Vercel key from step 2 is missing, or you didn't redeploy after adding it.

## 5. (Optional) Café-only attendance

**How it works:**

- Vercel tells the server the public IP address each request came from.
- Vercel's documentation says it overwrites the `X-Forwarded-For` header and doesn't pass along IPs supplied by the caller, specifically to prevent IP spoofing.
- So the server uses only Vercel's own address. The browser never sends one, and anything a phone claims is ignored.
- The server is careful when it can't trust the address. If it isn't running on Vercel, the address is missing or garbled, or Vercel's copies disagree, the IP counts as *unknown*. With the restriction on, staff are then refused and told to use the café Wi-Fi or ask a manager.

**Before you switch it on, check:**

- **You need a fixed (static) public IP from your internet provider.** Many home and fibre plans change IP from time to time, or share one IP among many customers (called CGNAT). With a changing IP, staff get refused whenever it changes. With a shared IP, people outside the café but on the same provider could pass the check. Ask your provider for a **static public IP** (usually a business plan).
- **Don't put another proxy in front of Vercel**, such as Cloudflare's orange-cloud proxy, a reverse proxy, or a load balancer. Every request would then appear to come from the proxy, and staff would be refused. Supporting that needs Vercel's paid *Trusted Proxy* feature, which HWYL doesn't use.
- **Staff must be on the café Wi-Fi**, not mobile data or a VPN.
- **If your provider uses IPv6**, phones may connect with an IPv6 address. Use *Detect* (below) on a staff phone too, and add both addresses if they differ.

**Steps (at the café, on the café Wi-Fi):**

1. **Jun → Attendance → Café-only attendance → Detect this device's network.** The server shows the public IP it sees.
2. Click **Add it**, or type the address. You can also enter a range like `203.0.113.0/28` if your provider gave you a block. Private addresses (`192.168…`, `10…`) are refused because they never match, and so are very wide ranges.
3. Switch the restriction **on**.
4. Test it: on a phone using mobile data, **Clock in** should be refused with a helpful message. On the café Wi-Fi it should work.

**Who it applies to:** staff clocking in on their own phones, and nothing else. Owners and managers are never restricted, Jun's Today board **In/Out** buttons still work from anywhere, and no other part of HWYL is affected. If the café's IP changes and staff get stuck, switch the restriction off, or add the new address.

There's no IP to configure in code, and none is hard-coded: the list lives in your database and is managed on that screen.

### Good to know

- **Double taps and bad connections are safe.** Each tap carries a one-time code, so a retry never records twice. A second clock-in, or a clock-out with no open shift, is refused by the database.
- **Times** are saved in UTC on the server and always shown in Philippine time.
- **One record per person per day.** After clocking out, a second clock-in on the same day is refused; a manager can add or correct it.
- **Removing a login** (Jun → Staff → person → *Remove login…*) deletes that sign-in but keeps their attendance history.
- **Local testing:** `npm run dev` doesn't run `/api`, so clock-in shows "server isn't available here". Use the deployed site, or `vercel dev`.

---

# Phase 7 update: Reports, notification settings and polish (about 5 minutes)

## 1. Run the Phase 7 SQL

1. Supabase → **SQL Editor** → **New query**.
2. Open `supabase/migrations/0015_reports_notifications.sql`, copy **all** of it, paste, click **Run**.
3. You should see **"Success. No rows returned"**. If a warning appears, click **Run this query**.

It only adds rules and functions; none of your data changes. It's safe to run twice.

## 2. Upload the code

As before: upload the contents of the unzipped `hwyl` folder to GitHub over the old files, then **Commit changes**. Vercel updates itself in about a minute.

## 3. Check it

1. **Settings → System check**: *Reports & notification settings (file 0015)* says **Ready**.
2. Open **Reports** in the menu. There are 11 reports:
   - **Sales:** daily, weekly, monthly, annual and product performance
   - **Money:** profit & loss, cash flow and expenses
   - **Stock:** the inventory report
   - **Personal:** task completion and goal progress
3. Open any report and change the dates. **Download CSV** saves files that Excel or Google Sheets can open. **Print / PDF** opens your browser's print window: choose *Save as PDF* to get a file. Only the report prints, not the menus.
4. **Settings → Notifications**: switch off an alert type you don't want. New alerts of that type stop; old ones stay until you dismiss them.
5. In the café, **Ramon's** bubble now shows this month's profit or loss so far.

### Good to know

- **Unpaid bills:** every Monday at 9:07 AM, owners and managers get one alert if any bill has been unpaid for more than a week.
- **CSV files keep plain numbers** (no ₱ sign or commas) so spreadsheets can add them up. A blank profit shows as "Not enough data", never as 0.
- **Reports use the same calculations as the dashboards**, so Ramon, Bea and the reports always agree.
- **Personal reports** (tasks, goals) only ever include your own records.

---

# Phase 6 update: Sales calendar, Ramon, Tess and Jun (about 10 minutes)

No new server program this time: one SQL file and the new code.

## 1. Run the Phase 6 SQL

1. Supabase → **SQL Editor** → **New query**.
2. Open `supabase/migrations/0014_finance_inventory_operations.sql`, copy **all** of it, paste, click **Run**.
3. You should see **"Success. No rows returned"**. A warning about destructive operations is expected: click **Run this query**.

It's safe to run twice. It adds functions and triggers only; it doesn't change or delete any of your data.

## 2. Upload the code

Same as before: in GitHub, upload the contents of the unzipped `hwyl` folder over the old files (drag the folders in, then **Commit changes**). Vercel redeploys by itself in about a minute.

## 3. Check it

1. **Settings → System check** → *Profit, inventory & operations engine (file 0014)* says **Ready**.
2. **Bea (Sales)** opens on the new **Calendar**. Press on a day and drag to another day: the whole page (numbers, charts, best-sellers, transactions, profit) changes to those dates. Click **Wk** for a week, the month name for the whole month. Use **Pick comparison dates on the calendar** to compare two periods. **List** (top right) brings back the old filters.
3. **Ramon (Business overview)**: switch between **Profit (accrual)** and **Cash flow**. Any warning in the yellow box tells you what data is missing. Try **Profit & loss CSV**.
4. **Tess (Inventory)**: **Add item** for something on your shelf with how much you have now. Then **+ Buy** to record a delivery (tick *also record as an expense* only if Lito hasn't already recorded that bill) and **Count** to match a real shelf count.
5. **Jun (Operations)**: add your team in **Staff**, then go to **Today**: tick a checklist task, clock someone **In**, and set the café to **Open**. The top bar's open/closed badge follows what you set here.
6. The top bar's third box now shows **Profit this month** (or "Not enough data" with the reason when you hover it).

### Good to know

- **Accrual vs cash.** *Profit* counts sales and costs on the day they happen, paid or not. *Cash flow* counts money on the day it actually moved. They differ because of unpaid bills, stock bought in advance and equipment: Ramon's page explains the difference with your own numbers.
- **No double counting.** Cost of goods comes from Loyverse's item costs at each sale. Stock purchases are cash out, but they don't reduce profit a second time. Equipment is an asset, not a running cost.
- **Item costs matter.** If an item has no cost in Loyverse, profit is marked *estimated* (or "Not enough data" if no items have costs). Add costs in Loyverse → Items.
- **Stock is never deducted automatically** unless you switch it on in Tess → Settings. Until then, recipes only show *theoretical* usage next to what you recorded. Switching it on affects new sales only.
- **History is kept.** Stock movements can't be edited or deleted; fix mistakes with a count or adjustment. Staff are set to "No longer working here" instead of being deleted.
- **Daily checklists** are created from Jun's templates when you open the Today board (for today or a future day). Editing a template doesn't change past days.

---

# Phase 5 update — Loyverse & Bea's Sales dashboard (about 20 minutes)

This phase has one new kind of step: putting a small **server program** (an "Edge Function") into Supabase. It's the only place your Loyverse token is ever used. You do it all in the Supabase website.

## 1. Run the sales SQL

Supabase → **SQL Editor** → New query → paste all of `supabase/migrations/0012_sales_engine.sql` → **Run** → "Success".

## 2. Put the server program into Supabase

1. In Supabase, click **Edge Functions** in the left menu.
2. Click **Deploy a new function** and choose **Via Editor**.
3. Name it exactly: `loyverse-sync`
4. Delete the sample code in the editor. Open `supabase/functions/loyverse-sync/index.ts` from the zip (or GitHub), copy **all** of it, and paste it in.
5. Click **Deploy function** and wait for "Deployed".
6. Open the function's **Details** (or **Settings**) and turn **OFF "Enforce JWT verification"** (sometimes called "Verify JWT"). Click **Save**.
   *Why: the function checks who you are itself. The 15-minute timer and Loyverse's instant updates don't send a user login, so the built-in check would block them.*

You don't need to add any secrets. The function automatically gets your project's address and database access from Supabase.

## 3. Switch on automatic syncing

SQL Editor → New query → paste all of `supabase/migrations/0013_loyverse_schedule.sql` → **Run**. At the end you should see **hwyl-loyverse-sync** in the list of jobs.
*(If it says `pg_net` isn't available: **Database → Extensions** → search **pg_net** → **Enable**, then run it again.)*

## 4. Upload the website update

Unzip `hwyl-phase-5.zip` → GitHub **hwyl** repo → **Add file → Upload files** → drag in everything inside `hwyl` → **Commit changes**. Wait for Vercel to show **Ready**.

## 5. Connect Loyverse

1. In Loyverse **Back Office** → **Settings → Access tokens** → **+ Add access token** → name it `HWYL` → **Save** → copy it.
2. In HWYL → **Settings → Loyverse connection**, paste the token. Choose **Import sales from** (the first day you want history for), then click **Connect & import**.
3. Leave the page open while it imports. A long history arrives in chunks of a few thousand receipts and the message counts up. If you close the page, the 15-minute job keeps going where it stopped.

**Don't paste the token anywhere else**, including chats or emails. It gives full access to your Loyverse account. If it ever leaks, delete it in Loyverse and connect again with a new one.

## 6. Check it

- **Settings → System check:** "Sales engine (file 0012)" and "Loyverse" are green.
- **Click Bea** in the café (or **Sales** in the menu):
  - **Totals:** net and gross sales, transactions, average transaction, discounts, refunds, plus taxes and tips shown separately. Each compares with an earlier period.
  - **Periods:** today, this week or month, last month, this year, or custom dates. Compare with the same days last month or year, or any dates you pick.
  - **Charts:** a net sales trend by day, week, month or year, plus by category, by payment method (Cash/GCash/Maya…) and busiest hours.
  - **Product performance:** best and least sellers, with cost and margin where Loyverse has item costs. Downloads as CSV.
  - **Transaction history:** every receipt, with the items on it. Downloads as CSV.
  - **Target vs actual:** click **Set targets** to enter monthly net-sales goals. Bea shows whether you're ahead or behind pace.
- The **top bar** now shows **Today's sales** from Loyverse.
- **Compare with Loyverse:** pick yesterday in HWYL and in the Loyverse Back Office sales summary. Net sales should match. If prices include VAT, check the tax line too. Tell me if anything differs.

### Good to know
- **Item costs:** cost of goods and margins only work if your items have a **cost** in Loyverse. Without them HWYL says "Not enough data" instead of guessing.
- **Nothing is ever duplicated.** Each receipt is saved under Loyverse's own receipt number, so syncing again only updates it. A raw copy of every receipt is kept for audit.
- **Disconnect** removes the token from the server. Imported sales stay.

---

# Phase 4 update — Mika, your Personal Assistant (about 10 minutes)

## 1. Run two SQL files in Supabase (in order)

SQL Editor → New query → paste → Run, for each:

| Order | File | What it does |
|---|---|---|
| 1 | `supabase/migrations/0010_personal_assistant.sql` | The task carryover engine, complete/dismiss actions, reminder scheduling |
| 2 | `supabase/migrations/0011_schedules.sql` | Switches on the two server jobs: **00:01 Manila daily carryover** and **reminders every 5 minutes** |

At the end, file 2 shows a small table listing **hwyl-reminders** and **hwyl-task-rollover**. That means the jobs are on.

**If file 2 gives an error about `pg_cron`:** in Supabase, open **Integrations → Cron** (or **Database → Extensions**, search "pg_cron") and click **Enable**. Then run file 2 again.
*(Without it, Mika still works. Carryover happens the moment you open Mika's page, and reminders are checked every minute while the site is open. The jobs just make it happen at midnight even when nobody is looking.)*

## 2. Upload the code

Unzip the project zip → GitHub **hwyl** repo → **Add file → Upload files** → drag in everything inside `hwyl` → **Commit changes**. Wait for Vercel to show **Ready**.

## 3. Try it

Click **Mika** in the café (or **Personal Assistant** in the menu).

| Tab | What it does |
|---|---|
| **Today** | Your list for today: carried-over tasks first, then today's, then what you've done. **Quick add** a task by typing and pressing Enter. Tick to complete; ✕ dismisses (with Undo). Today's **habits** and **upcoming reminders** are on the right. |
| **All tasks** | Every task. Edit it, **Stop** it (history is kept) or delete it for good. Repeats: daily, weekdays, certain days, monthly, or every N days. |
| **Overdue & carried** | Everything waiting, oldest first, showing its original due date. Plus repeating tasks you missed in the last 30 days, with **Restore**. |
| **Completed** | A 30-day chart of finished tasks. Click a day to see what you completed. **Completion report** downloads 90 days as CSV. |
| **Life goals** | Unlimited goals by category. Measure progress by milestones, a number (₱, km, books…) or your own %. Each goal has its own page with a progress chart. |
| **Habits** | Tick daily or "3× a week" habits, see streaks 🔥, and fill in missed days on a 5-week grid. |
| **Reminders** | One-time, daily, weekly, monthly, yearly (birthdays) or every N days. Notify at the time or up to a day before. |

**The bell 🔔** (top right) is your notification center: reminders, carryover summaries and, later, low stock and sync problems. Tick **Browser pop-ups** to also get a pop-up while HWYL is open in a browser tab. *HWYL does not send phone push notifications.*

**Settings → Personal task carryover** lets you choose what happens to unfinished one-off and repeating tasks.

### How carryover works (the rules you asked for)
- Just after midnight (Manila), unfinished tasks **move** to the new day. They keep their **original creation date and original due date**, and get a "carried over" label.
- A task **never appears twice**, because the same record moves forward instead of being copied.
- Repeating tasks: a new one appears on each scheduled day. If yesterday's wasn't done, it's marked **missed** (you can change this, but it's never shown twice in one day).
- Completed tasks go to the **Completed** archive. The next repeat still appears as scheduled.
- **Nothing is deleted** by the carryover. Every move is recorded in the task's history.
- **Run carryover now** (bottom of Today) does it by hand. It's safe to click any number of times.

---

# Phase 3 update — Lito's expense tracker (about 5 minutes)

**No SQL to run this time.** The tables were created in Phase 1.

1. Unzip the project zip.
2. GitHub → your **hwyl** repo → **Add file → Upload files** → drag in **everything inside** the `hwyl` folder → **Commit changes**.
3. Wait for Vercel to show **Ready**, then click **Lito** in the café (or **Expenses** in the menu).

## What to try

| Tab | What it does |
|---|---|
| **Expenses** | Add, edit and delete expenses. Attach a receipt photo or PDF. Mark bills paid with one click. Filter by period, category, status, payment method or recurring. Search. Totals for paid and unpaid. **Export** downloads exactly what's on screen as a CSV for Excel. |
| **Monthly report** | Totals for any month, a comparison with the previous month, the split into operating / stock / equipment, a "where the money went" chart, a 12-month trend, payment methods, top vendors and unpaid bills. **Show data tables** gives the same numbers as tables. **Download report** saves a CSV. |
| **Recurring bills** | Every bill you marked "Recurring", with its next due date (red if overdue). **Record next** pre-fills the next payment for you. Nothing is ever recorded automatically. |
| **Suppliers** | Your vendors list. You can also save a new one straight from the expense form. |
| **Categories** | The 16 built-in categories, plus your own. Each has a **type** that decides how it counts in the profit report. |

**Importing a spreadsheet:** Expenses → **Import** → **Download template** to see the format. Save your sheet as CSV and choose it. You'll see a preview first: rows with problems are skipped, and rows that look already recorded are left unticked. After importing, **Undo this import** removes that whole batch.

**A quick test:** add a ₱100 "Test" expense dated today. The top bar's *Today's expenses* updates straight away, and Lito's bubble in the café changes. Delete it afterwards.

---

# Phase 2 update — step by step (about 10 minutes)

Phase 2 adds the playable café, customizable characters and a logo upload. You already did the Phase 1 setup, so this is just an update.

## 1. Run one new SQL file in Supabase

Supabase → **SQL Editor** → **New query** → paste all of `supabase/migrations/0009_branding.sql` → **Run**. You should see "Success". (It's safe to run again if you're unsure.)

## 2. Upload the new code to GitHub

1. Unzip the project zip.
2. On GitHub, open your **hwyl** repository → **Add file → Upload files**.
3. Open the unzipped `hwyl` folder, select **everything inside it**, and drag it onto the page. GitHub replaces files that changed and adds the new ones.
4. Commit message: `Phase 2: virtual café`. Click **Commit changes**.
5. Vercel rebuilds automatically. In Vercel → **Deployments**, wait about a minute until the newest one says **Ready**.

## 3. Check it works

- **Home page:** a cutaway café with a kitchen, coffee station, cashier counter, indoor and outdoor dining, the manager's office and your personal corner.
- **Your team in the café:** Tess (kitchen), Jun (coffee station), Bea (behind the counter), Lito (office), Ramon (dining room), Mika (personal corner). They walk around the café, pause, and return to their stations: Jun delivers to tables and steps outside, Ramon checks the dining room and terrace, Tess pops into the office. Anyone you hover over stops and waits.
- **Hover** over a person for their card. **Click** a person, or objects like the cash register, espresso machine, fridge, desk or reading chair, to open that dashboard. **Click a room's floor** to pin its info card.
- **Status bubbles** come from your real data. Right now Bea shows **!** because Loyverse isn't connected, and Lito and Ramon show **…** because there's no data yet.
- **Time of day** follows Manila time: morning, daytime, golden hour and night (lamps and string lights glow). Preview night by adding `?hour=21` to the end of your site's address.
- **Phones:** the café shrinks to fit and a "Your team" list appears below it.
- **Settings → Your café team:** rename anyone and change skin tone, hair colour, hairstyle and outfit with a live preview. Save, then go back to the café.
- **Settings → Business profile → Upload logo:** your logo appears in the top bar.
- **Settings → System check:** all green except Loyverse ("Not connected yet").

If **Logo storage** shows a red ✗, step 1 wasn't run.

---

# Phase 1 setup — step by step

You'll do four things: **(A)** put the code on GitHub, **(B)** set up the database in Supabase, **(C)** deploy on Vercel, **(D)** create your account and check it works. No software needs to be installed on your computer. Allow about 30 minutes.

## A. Put the code on GitHub

1. Unzip the project zip on your computer. You'll get a folder called `hwyl`.
2. Go to **github.com → the "+" (top right) → New repository**.
   - Name: `hwyl-simulator`
   - Choose **Private**
   - Leave "Add a README" **unticked**
   - Click **Create repository**.
3. On the next page click the link **"uploading an existing file"**.
4. Open the `hwyl` folder, select **everything inside it** (not the folder itself) and drag it into the GitHub page.
   - On a Mac, press **Cmd + Shift + .** in Finder first so the hidden files `.gitignore` and `.env.example` show up, and include them.
   - You should see folders `docs`, `public`, `src`, `supabase` and files like `package.json`, `index.html`, `vercel.json`.
5. Commit message: `Phase 1: foundation`. Click **Commit changes**.

✅ **Check:** your repository page shows the `src` and `supabase` folders.

## B. Set up the database in Supabase

The database is created by running the SQL files, **in order**, one at a time.

1. Open your project at **supabase.com/dashboard**.
2. Left menu → **SQL Editor** → **New query** (the "+" button).
3. On GitHub (or in your unzipped folder) open `supabase/migrations/0001_foundation.sql`. Copy **all** of it (on GitHub: the "Copy raw file" button at the top right of the file).
4. Paste into the Supabase SQL Editor and click **Run** (or Ctrl/Cmd + Enter).
5. You should see **"Success. No rows returned"**.
6. Repeat steps 2–5 for each file, in this exact order:

   | Order | File | Creates |
   |---|---|---|
   | 1 | `0001_foundation.sql` | profiles, business, membership, security helpers |
   | 2 | `0002_sales_loyverse.sql` | sales, products, Loyverse connection & logs, sales targets |
   | 3 | `0003_expenses.sql` | expenses, categories, suppliers, private receipt storage |
   | 4 | `0004_inventory.sql` | stock items, stock movements, recipes |
   | 5 | `0005_operations.sql` | employees, schedules, attendance, checklists, incidents |
   | 6 | `0006_personal.sql` | tasks & carryover, goals, reminders, habits, notifications |
   | 7 | `0007_bootstrap.sql` | the first-login setup that creates HWYL Community Cafe |
   | 8 | `0008_grants.sql` | lets signed-in users reach the tables (security rules still apply) |
   | 9 | `0009_branding.sql` | logo storage (Phase 2) |
   | 10 | `0010_personal_assistant.sql` | task carryover engine & reminders (Phase 4) |
   | 11 | `0011_schedules.sql` | midnight & 5-minute server jobs (Phase 4) |
   | 12 | `0012_sales_engine.sql` | sales import & report functions (Phase 5) |
   | 13 | `0013_loyverse_schedule.sql` | 15-minute Loyverse sync (Phase 5, after deploying the function) |
   | 14 | `0014_finance_inventory_operations.sql` | profit engine, stock purchases & counts, recipes usage, daily operations board (Phase 6) |
   | 15 | `0015_reports_notifications.sql` | notification switches, weekly unpaid-bill alert, product report (Phase 7) |
   | 16 | `0016_staff_attendance.sql` | staff logins, clock in/out, café-network setting, audited corrections |

   Supabase may show a warning like *"This query has destructive operations"* or *"…contains statements that may affect RLS"*. That's expected — click **Run this query**.

7. **Security check.** In a new query, run:

   ```sql
   select * from hwyl_security_check();
   ```

   Every row should show `rls_enabled = true`. (RLS = Row Level Security: the rules that stop anyone except you from reading your data.)

8. **Get your two connection values.** Left menu → **Project Settings** (gear icon) → **API** (may be called **Data API** / **API Keys**). Copy:
   - **Project URL** — looks like `https://abcdefgh.supabase.co`
   - **anon public** key (newer projects call it the **publishable** key, starting `sb_publishable_…`)

   ⚠️ **Never** copy the `service_role` / **secret** key into the website or GitHub. We'll only use it inside Supabase itself in Phase 5.

## C. Deploy on Vercel

1. Go to **vercel.com → Add New… → Project**.
2. Find `hwyl-simulator` in the list and click **Import** (if it's missing, click "Adjust GitHub App Permissions" and give Vercel access to that repo).
3. Framework Preset should say **Vite**. Leave build settings as they are.
4. Open **Environment Variables** and add two:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon / publishable key |

5. Click **Deploy**. After about a minute you'll get a web address like `https://hwyl-simulator.vercel.app`. Copy it.
6. Back in Supabase: **Authentication → URL Configuration**:
   - **Site URL:** paste your Vercel address.
   - **Redirect URLs → Add URL:** your Vercel address followed by `/**` (e.g. `https://hwyl-simulator.vercel.app/**`).
   - Save. (This makes the email-confirmation link send you back to your site, not to "localhost".)

## D. Create your account and check it works

1. Open your Vercel address. You'll see the HWYL sign-in screen.
2. Click **"First time here? Create the owner account"**, enter your name, email and a password (8+ characters).
3. Check your email for a message from Supabase and click the confirmation link.
4. Back on the site, sign in.
5. The site sets up **HWYL Community Cafe** for you automatically (first login only).

✅ **What you should see:**
- The café home page with your six team members: Bea, Lito, Ramon, Tess, Jun and Mika.
- The top bar showing the Manila date and time, Open/Closed, **Today's sales: Not connected**, **Today's expenses: None recorded**, **Profit status: Not enough data**. These are honest: there's no sales or expense data yet.
- **Settings → System check:** green ticks (business loaded, 16 expense categories, 3 checklists, logo storage) and Loyverse marked "Not connected yet".
- **Settings** lets you change the business name, address, operating hours and character names. Change something, click Save, refresh the page — it should still be there. That proves the website is saving to your database.

## E. Lock the door (important)

Right now anyone who finds your web address could create an account. They wouldn't see your data (each account is sealed off), but there's no reason to allow it.

**Supabase → Authentication → Sign In / Providers** (or **Providers → Email**) → turn **off** "Allow new users to sign up" → Save.

You can still sign in. If you add staff accounts later, you'll invite them from Supabase.

---

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "Almost there: connect Supabase" | Vercel doesn't have the two environment variables. | Vercel → Project → Settings → Environment Variables. Add both exactly as named, then **Deployments → ⋯ → Redeploy**. |
| "The database isn't set up yet" after signing in | One of the SQL files wasn't run (usually 0007). |
| "permission denied for table …" | File 0008 wasn't run. | Run `0008_grants.sql`. |
| "The loyverse-sync server function isn't reachable" | The Edge Function isn't deployed, has a different name, or still has JWT enforcement on. | Phase 5 step 2: name `loyverse-sync`, **Enforce JWT verification OFF**. |
| "Loyverse rejected the access token" | Token deleted, expired or mistyped. | Make a new token in Loyverse and connect again. | Run any missing files in order. Running a file twice gives an "already exists" error — that's harmless, it means it was already done. |
| `relation "public.businesses" does not exist` when running a SQL file | Files were run out of order. | Run them in order, starting from the first one that failed. |
| Confirmation email link opens `localhost` | Site URL not set. | Do step C6, then sign up again or use "Resend" in Supabase → Authentication → Users. |
| "Wrong email or password" | Typo, or email not confirmed yet. | Check your inbox (and spam) for the confirmation email. |
| "Email rate limit exceeded" | Supabase's free email service sends only a few emails per hour. | Wait an hour, or confirm the user manually: Supabase → Authentication → Users → ⋯ → Confirm. |
| Vercel build fails | Usually a file didn't upload. | Check GitHub has `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html` at the top level (not inside an `hwyl` subfolder). |

If you're stuck, copy the exact error message and send it to me.

---

## For developers: running locally (optional)

Requires Node.js 20+.

```bash
npm install
cp .env.example .env.local    # then fill in the two values
npm run dev                   # http://localhost:5173
npm run build                 # type-check + production build
```

Add `http://localhost:5173/**` to Supabase redirect URLs if you sign up locally.
