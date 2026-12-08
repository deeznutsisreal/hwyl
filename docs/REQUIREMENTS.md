# Original product brief

_The owner's full brief, kept here as the source of truth. Later additions are listed at the end and in CLAUDE.md._

# PROJECT: HWYL LIFE & BUSINESS SIMULATOR
## A Sims-Inspired Interactive Café Management and Personal Life Dashboard

Act as a senior full-stack software engineer, database architect, UI/UX designer, and product developer.

I want you to build a fully functional web application called **HWYL Life & Business Simulator**.

This is a combination of:
1. A Sims-inspired virtual café environment.
2. A real-time business intelligence and financial management dashboard.
3. A café operations and inventory management system.
4. A personal productivity and life-goals management system.

This is NOT simply a conventional dashboard with charts and tables. The main interface should look and feel like a playable life simulation game.

I want to interact with the virtual café by clicking characters, rooms, objects, and different areas of the environment. Every interactive character represents a specific database module and opens its corresponding dashboard.

The application must be functional, database-connected, and deployable through GitHub and Vercel using Supabase as the backend.

---

# PART 1: TECHNOLOGY AND ARCHITECTURE

Use the following technology stack:

- Frontend: React with TypeScript.
- Styling: Tailwind CSS.
- Animations: Framer Motion or an appropriate lightweight animation library.
- Database: Supabase PostgreSQL.
- Authentication: Supabase Auth.
- Backend: Supabase Edge Functions.
- Data visualization: Recharts.
- Hosting: Vercel.
- Source control: GitHub.
- POS integration: Official Loyverse REST API.

Use the existing GitHub repository if I provide one. Inspect the current codebase before making changes. Preserve working features and existing configurations unless modifications are necessary.

Requirements:

- Responsive web application.
- Desktop-first experience.
- Mobile-compatible layout.
- Persistent database storage.
- Real database queries, not hardcoded sample statistics.
- Proper loading, error, and empty states.
- Secure authentication.
- Supabase Row Level Security.
- Environment variables for credentials.
- No API secrets exposed in frontend code.

Use Philippine Standard Time (Asia/Manila) as the default timezone and Philippine Peso (PHP / ₱) as the default currency.

---

# PART 2: MAIN GAME ENVIRONMENT

## Visual Concept

Create an interactive isometric or 2.5D virtual café environment inspired by The Sims.

The café should represent HWYL Community Cafe.

The environment should include:

1. Kitchen.
2. Coffee preparation station.
3. Cashier and ordering counter.
4. Indoor dining area.
5. Outdoor dining area.
6. Café manager's office.
7. Personal corner.

The environment should look like a functioning café rather than a generic business dashboard.

Visual direction:
- Cozy and welcoming.
- Modern Filipino contemporary café.
- Warm brown, dark maroon, deep sepia, cream and muted earthy colors.
- Soft lighting.
- Wooden textures.
- Indoor plants.
- Realistic café furniture.
- Modern but playful game-inspired interface.

Use original or appropriately licensed graphics. Do not copy The Sims characters, assets, logos or proprietary artwork.

## Character Interaction

Create six primary characters.

Each character should:
- Have a unique appearance.
- Have a name and role.
- Have subtle idle animations.
- Be clickable.
- Display a short description on hover.
- Display a notification or status indicator when attention is needed.
- Open a dedicated dashboard when clicked.
- Have a back button to return to the café.

The characters should visually appear inside the virtual environment, not just in a separate navigation sidebar.

Provide a fallback dashboard navigation for mobile devices.

---

# PART 3: SIX MAIN CHARACTERS

## CHARACTER 1: SALES MANAGER

Purpose: Monitor café revenue and sales performance.

Connect this module to Loyverse.

Display:

- Gross sales.
- Net sales.
- Total discounts.
- Refunds.
- Number of transactions.
- Average transaction value.
- Sales by day.
- Sales by week.
- Sales by month.
- Sales by year.
- Best-selling products.
- Least-selling products.
- Sales by product category.
- Sales by payment method.
- Sales trends.
- Sales target versus actual sales.

Include:

- Daily sales chart.
- Weekly sales chart.
- Monthly sales chart.
- Product performance table.
- Transaction history.
- Date filters.
- Export to CSV.

Allow me to compare any two periods.

Example:
December 1–7 versus November 24–30.

Use actual imported Loyverse data.

Do not invent or generate actual sales figures.

## CHARACTER 2: ACCOUNTANT

Purpose: Record and monitor all café expenses.

Build a complete expense management module.

Expense categories must include:

- Rent.
- Electricity.
- Water.
- Internet.
- Salaries.
- Payroll.
- Ingredients.
- Coffee beans.
- Milk and dairy.
- Packaging.
- Cleaning supplies.
- Maintenance.
- Equipment.
- Marketing.
- Transportation.
- Miscellaneous.

Allow manual expense entry.

Every expense must have:

- Expense name.
- Category.
- Amount.
- Transaction date.
- Payment method.
- Vendor or supplier.
- Description.
- Receipt or attachment.
- Recurring or one-time classification.
- Paid or unpaid status.
- Payment date.
- Created timestamp.

Features:

- Add expense.
- Edit expense.
- Delete expense with confirmation.
- Upload receipts.
- Filter by category.
- Filter by date.
- Filter by payment status.
- View recurring expenses.
- Monthly expense report.
- Expense breakdown charts.
- Export to CSV.

Allow expenses to be entered manually or imported from CSV.

Do not assume Loyverse contains all operating expenses.

## CHARACTER 3: GENERAL MANAGER

Purpose: Provide a complete overview of HWYL's financial health.

This is the main business intelligence module.

Display:

- Total gross sales.
- Net sales.
- Cost of goods sold.
- Gross profit.
- Operating expenses.
- Net operating profit.
- Net profit, when all applicable costs and adjustments are recorded.
- Profit margin.
- Cash inflows.
- Cash outflows.
- Net cash flow.
- Total transactions.
- Average transaction value.
- Sales targets.
- Actual performance versus target.

Use these calculation rules:

Gross sales = Sales before discounts and refunds.

Net sales = Gross sales - Discounts - Refunds.

Gross profit = Net sales - Cost of Goods Sold.

Operating profit = Gross profit - Operating Expenses.

Cash flow = Actual cash inflows - Actual cash outflows.

Clearly separate accounting profit from cash flow.

Do not double-count COGS as an operating expense.

Display:
- Daily financial summary.
- Weekly financial summary.
- Monthly financial summary.
- Annual financial summary.
- Revenue versus expenses.
- Profit trends.
- Profit margin trends.
- Financial performance comparison.

Allow custom date ranges.

All calculations must be based on database records.

If a value is unavailable, display "Not enough data" instead of assuming zero.

## CHARACTER 4: INVENTORY MANAGER

Purpose: Monitor stock and ingredient consumption.

Create an inventory management system.

Track:

- Coffee beans.
- Milk.
- Syrups.
- Chocolate.
- Matcha.
- Tea.
- Fruits.
- Sugar.
- Ice.
- Cups.
- Lids.
- Straws.
- Packaging.
- Other ingredients.

Each inventory item should contain:

- Item name.
- Category.
- Unit of measurement.
- Current stock.
- Minimum stock.
- Maximum stock.
- Purchase price.
- Supplier.
- Last purchase date.
- Expiration date, if applicable.
- Stock status.

Features:

- Add inventory item.
- Edit inventory.
- Record purchases.
- Record stock adjustments.
- Record waste and spoilage.
- Low-stock notifications.
- Inventory valuation.
- Stock movement history.
- Supplier records.
- Inventory CSV import/export.

Create a recipe and ingredient mapping system.

Example:

HWYL Latte:
- Coffee beans: 14g.
- Milk: configurable amount.
- Other ingredients: configurable.

When sales are imported, optionally calculate theoretical ingredient consumption based on product recipes.

IMPORTANT:
Do not automatically deduct actual inventory unless I explicitly enable this feature. Distinguish theoretical consumption from physically verified stock.

Integrate with Loyverse inventory information where available.

## CHARACTER 5: CAFÉ OPERATIONS MANAGER

Purpose: Monitor daily café operations.

Include:

- Employee directory.
- Staff schedules.
- Attendance records.
- Daily operating status.
- Opening checklist.
- Closing checklist.
- Cleaning checklist.
- Maintenance records.
- Operational incidents.
- Staff assignments.
- Daily manager notes.

Create configurable operational checklists.

Allow tasks to be assigned to employees and marked complete.

Provide daily operational summaries.

Keep this module separate from financial records.

## CHARACTER 6: PERSONAL ASSISTANT

Purpose: Manage my personal life, goals, reminders, habits and productivity.

This should be a complete personal productivity system.

Create four sections.

### A. DAILY TASKS

Allow me to create daily tasks.

Each task should include:

- Task name.
- Description.
- Category.
- Priority.
- Due date.
- Recurrence.
- Completion status.
- Original creation date.
- Original due date.
- Completion date.
- Carryover status.

Example tasks:

- Exercise.
- Read the Bible.
- Take supplements.
- Spend quality time with family.
- Review café performance.
- Work on personal projects.
- Read for 20 minutes.

Allow me to add, edit, complete and delete tasks.

### B. TASK CARRYOVER AND ARCHIVING

This is a critical feature.

Implement the following rules:

1. When a task is completed, archive it in the completed task history.
2. When a task is not completed by the end of the day, automatically carry it over to the next day.
3. Preserve the original creation date and original due date.
4. Never create duplicate carryover tasks.
5. Recurring tasks should be generated according to their recurrence schedule.
6. Completed recurring tasks should be archived, while the next scheduled occurrence remains available.
7. Allow me to view completed tasks by date.
8. Allow me to view overdue and carried-over tasks.
9. Do not permanently delete task history during daily rollover.
10. Provide a manual option to dismiss or cancel a task.

Use Asia/Manila timezone.

Daily rollover should be handled by a secure backend scheduled process, not by relying on the browser being open.

I should also be able to manually trigger the rollover if needed.

### C. LIFE GOALS

Create a long-term goal management system.

Each goal should have:

- Goal title.
- Description.
- Category.
- Start date.
- Target date.
- Target amount or milestone, if applicable.
- Current progress.
- Progress percentage.
- Status.
- Notes.
- Milestones.

Example categories:

- Health and fitness.
- Family.
- Financial.
- Business.
- Career.
- Personal development.
- Spiritual growth.
- Travel and experiences.

Allow me to create unlimited goals.

Each goal should have its own progress dashboard.

Allow milestones to be checked off.

Show an overall goal progress overview.

### D. REMINDERS AND HABITS

Create a reminder management system.

Support:

- One-time reminders.
- Daily reminders.
- Weekly reminders.
- Monthly reminders.
- Custom recurring schedules.
- Important dates.
- Appointments.
- Habit tracking.

Include a notification center.

Do not claim to send mobile push notifications unless the required browser notification or push infrastructure is implemented.

---

# PART 4: MAIN DASHBOARD AND NAVIGATION

The home screen must be the virtual café.

However, include an accessible navigation system with:

- Virtual Café.
- Business Overview.
- Sales.
- Expenses.
- Inventory.
- Operations.
- Personal Assistant.
- Reports.
- Settings.

The main café should remain the primary experience.

Include a small top dashboard bar displaying:

- Current date and time.
- Current business status.
- Today's sales.
- Today's expenses.
- Current profit status.
- Notifications.

All figures must be sourced from the database.

---

# PART 5: LOYVERSE INTEGRATION

Use the official Loyverse REST API.

Documentation:
https://developer.loyverse.com/docs/

Build a secure integration through Supabase Edge Functions.

Support:

- Personal access token configuration initially.
- OAuth 2.0 architecture if needed later.
- Secure token storage.
- Manual synchronization.
- Scheduled synchronization.
- Webhook support where appropriate.
- Synchronization logs.
- Duplicate prevention.
- Error handling.
- Last successful synchronization timestamp.

Import relevant information:

- Receipts.
- Refunds.
- Receipt line items.
- Products.
- Product categories.
- Inventory levels.
- Payment methods.
- Shifts.
- Sales dates.
- Discounts.
- Taxes.
- Store information.

Use unique Loyverse identifiers to prevent duplicate imports.

Maintain a raw imported data record for audit purposes.

Make synchronization idempotent so repeating a sync does not duplicate sales.

Create a settings page where I can:

- Connect Loyverse.
- Disconnect Loyverse.
- Test the connection.
- Manually sync.
- See the last sync.
- View sync errors.

Do not expose access tokens or API credentials to the frontend.

Do not use fabricated API responses.

If credentials are not yet available, implement the integration architecture and show a clear "Not Connected" state.

---

# PART 6: DATABASE DESIGN AND SUPABASE SQL

Design a normalized PostgreSQL database.

Create SQL migrations for the following tables, adjusting names and relationships as necessary:

1. profiles
2. business_settings
3. loyverse_connections
4. loyverse_sync_logs
5. sales_receipts
6. sales_line_items
7. sales_payments
8. sales_refunds
9. products
10. product_categories
11. expenses
12. expense_categories
13. suppliers
14. inventory_items
15. inventory_movements
16. product_recipes
17. recipe_ingredients
18. employees
19. employee_schedules
20. attendance_records
21. operational_tasks
22. operational_incidents
23. personal_tasks
24. task_occurrences
25. task_history
26. personal_goals
27. goal_milestones
28. reminders
29. habits
30. habit_logs
31. daily_notes
32. notification_logs
33. sales_targets

Requirements:

- Proper primary keys.
- Foreign key relationships.
- Appropriate indexes.
- Created and updated timestamps.
- Unique constraints.
- Appropriate numeric precision for currency.
- Date and timestamp handling.
- Database constraints.
- Supabase Row Level Security policies.
- Secure access control.
- Referential integrity.

Create database views or functions for financial summaries where appropriate.

Use transactions for operations that must remain consistent.

Use database-side logic for task rollover and financial aggregation where appropriate.

The database should support future expansion to multiple branches, but initially configure one business: HWYL Community Cafe.

Do not store calculated financial totals as manually editable figures if they can reliably be derived from source transactions.

---

# PART 7: FINANCIAL REPORTING RULES

Create consistent financial calculations across the application.

Important distinctions:

- Sales are not profit.
- Discounts and refunds must be accounted for.
- Taxes must be identifiable separately.
- Tips must not automatically be treated as café revenue.
- COGS must not be counted twice.
- Unpaid expenses should be visible but distinguished from cash expenses already paid.
- Cash flow must use actual cash movements.
- Historical reports must not change unexpectedly when current inventory or expense information changes.

Support two financial views:

1. Accrual-oriented business performance.
2. Cash-based financial movement.

Provide clear explanations for each metric.

Where source data is insufficient, label the figure as incomplete or estimated.

---

# PART 8: REPORTS AND EXPORTS

Create downloadable reports:

- Daily sales report.
- Weekly sales report.
- Monthly sales report.
- Annual sales report.
- Expense report.
- Profit and loss report.
- Inventory report.
- Product performance report.
- Cash flow report.
- Personal task completion report.
- Goal progress report.

Support CSV exports.

Use date filters and customizable reporting periods.

---

# PART 9: SETTINGS

Create settings for:

- Business name.
- Business logo.
- Business address.
- Currency.
- Timezone.
- Operating hours.
- Sales targets.
- Expense categories.
- Inventory units.
- Character names.
- Character appearance.
- Notification preferences.
- Loyverse connection.
- Personal task rollover settings.

Allow me to customize the characters' names and appearances later.

---

# PART 10: USER EXPERIENCE

The interface should be beautiful, intuitive and game-like.

Avoid making it look like a generic SaaS admin template.

Use:

- Isometric café visuals.
- Interactive characters.
- Clickable objects.
- Animated transitions.
- Hover effects.
- Character status indicators.
- Floating information panels.
- Clean charts.
- Organized tables.
- Modal forms.
- Search and filters.
- Consistent typography.
- Responsive design.

Make the application feel like a management simulation game, while maintaining the reliability and clarity of a real financial management system.

---

# PART 11: DEVELOPMENT AND DELIVERY INSTRUCTIONS

I already have:

- A GitHub account.
- A Supabase project.
- A Vercel account.

I want this developed as a web application using my existing infrastructure.

IMPORTANT DEVELOPMENT INSTRUCTIONS:

1. First inspect my existing GitHub repository and identify the current framework and structure.
2. Do not overwrite or destroy existing working code.
3. Present the proposed application architecture.
4. Design the database schema.
5. Generate the complete Supabase SQL migration files.
6. Build the frontend and backend.
7. Build the virtual café environment and character interactions.
8. Connect all dashboards to actual Supabase data.
9. Implement Loyverse integration.
10. Implement task carryover and archiving.
11. Implement authentication and security.
12. Prepare the project for Vercel deployment.

Do not build everything as a static visual prototype.

Do not use hardcoded dashboard values as if they were actual financial records.

Use realistic demo data only in a clearly identified demo or development mode.

If an external API credential or configuration is missing, build the integration framework and tell me exactly what information is needed.

Do not fabricate successful connections.

## WORKING METHOD

I am not an experienced software developer.

Guide me step by step.

Do not dump hundreds of lines of SQL and expect me to know where to put them.

For every development phase:

- Explain what you are building.
- Explain why it is needed.
- Provide complete files rather than disconnected code fragments whenever possible.
- Tell me exactly where each file belongs.
- Tell me what to copy into Supabase SQL Editor.
- Tell me which environment variables to configure.
- Tell me what to commit to GitHub.
- Tell me how to verify that it works.
- Explain any errors in simple language.

Build in phases and test each phase before proceeding.

If you encounter a technical limitation, explain it and propose the best alternative rather than silently removing the requested functionality.

## FINAL OBJECTIVE

I want to open a website and see my virtual HWYL Café.

I should be able to click the Sales Manager and immediately see real sales figures from Loyverse.

I should be able to click the Accountant and see all expenses.

I should be able to click the General Manager and understand whether my café is actually making money.

I should be able to click the Inventory Manager and see my stock.

I should be able to click the Operations Manager and manage the daily café.

I should be able to click the Personal Assistant and manage my daily responsibilities, habits, reminders and life goals.

Everything should be connected, persistent, interactive and expandable.

Build this as a real application, not just a mockup.

---

# Additions after the original brief

1. **Characters walk around the café** like in a life-simulation game (Phase 2).
2. **Interactive sales calendar** with drag-to-select ranges, comparison and profit for the selected period. Full text in `CLAUDE.md` → *Additional requirement: interactive sales calendar*.
