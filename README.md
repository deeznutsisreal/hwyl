# HWYL Life & Business Simulator

A Sims-inspired café world for **HWYL Community Cafe**: click a character to open a real, database-connected dashboard for sales, expenses, profit, inventory, operations or your personal life.

**Built with:** React + TypeScript, Tailwind CSS, Framer Motion, Supabase (database, login, security), Vercel (hosting). Currency ₱ PHP, timezone Asia/Manila.

---

## Where we are: Phase 1 of 7 — Foundation

| Phase | What gets built | Status |
|---|---|---|
| **1** | Project, login, full database + security, app shell, top bar, settings | **← you are here** |
| 2 | The playable 2.5D café scene with the six animated characters | next |
| 3 | Accountant: expenses, receipts, CSV import/export | |
| 4 | Personal Assistant: tasks with midnight carryover, goals, habits, reminders | |
| 5 | Loyverse connection + Sales Manager dashboard | needs your Loyverse token |
| 6 | General Manager (profit & cash flow), Inventory, Operations | |
| 7 | Reports and exports, polish | |

See `docs/ARCHITECTURE.md` for how everything fits together.

---

# Phase 1 setup — step by step

You'll do four things: **(A)** put the code on GitHub, **(B)** set up the database in Supabase, **(C)** deploy on Vercel, **(D)** create your account and check it works. No software needs to be installed on your computer. Allow about 30 minutes.

## A. Put the code on GitHub

1. Unzip `hwyl-phase-1.zip` on your computer. You'll get a folder called `hwyl`.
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

The database is created by running 7 SQL files, **in order**, one at a time.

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
- A **Foundation check** panel: three green ticks (business loaded, 16 expense categories, 3 checklists) and Loyverse marked "Not connected yet".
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
| "The database isn't set up yet" after signing in | One of the SQL files wasn't run (usually 0007). | Run any missing files in order. Running a file twice gives an "already exists" error — that's harmless, it means it was already done. |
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
