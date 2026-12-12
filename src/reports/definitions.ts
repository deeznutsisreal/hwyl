import { supabase } from '../lib/supabase'
import { fetchExpenses, PL_CLASS, paymentMethodLabel, type PlClass } from '../accountant/data'
import { addDays, type Grain, type Preset, type Range } from '../sales/periods'
import type { FinancialSummary } from '../finance/financial'

/** A cell: numbers stay numbers (for CSV), null means "no value" and is shown with the column's empty text. */
export type Cell = string | number | null
export type Kind = 'text' | 'peso' | 'num' | 'pct' | 'date'
export interface Column { label: string; kind: Kind; empty?: string }
export interface Table { title: string; columns: Column[]; rows: Cell[][]; totals?: Cell[]; csvName: string }
export interface Stat { label: string; value: Cell; kind: Kind; note?: string }
export interface ReportData { stats: Stat[]; tables: Table[]; notes: string[] }
export interface Ctx { businessId: string; userId: string; range: Range; cmp: Range | null }

export type ReportGroup = 'Sales' | 'Money' | 'Stock' | 'Personal'
export interface ReportDef {
  id: string; group: ReportGroup; title: string; description: string
  preset: Preset; customStart?: (today: string) => Range
  period: 'range' | 'none'; compare?: boolean
  load: (ctx: Ctx) => Promise<ReportData>
}

const ND = 'Not enough data'
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const sum = (rows: Cell[][], i: number) => rows.reduce((a, r) => a + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0)
const round2 = (v: number) => Math.round(v * 100) / 100
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')
const pct = (a: number | null, b: number | null) => (a === null || !b ? null : round2((a / b) * 100))
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) {
    if (/financial_|product_performance|schema cache|could not find the function/i.test(error.message)) throw new Error(fn === 'product_performance' ? 'This report needs the Phase 7 database update: run 0015_reports_notifications.sql in Supabase.' : 'This report needs the Phase 6 database update: run 0014_finance_inventory_operations.sql in Supabase.')
    throw error
  }
  return data as T
}
/** Period column that reads well on screen and stays unambiguous in a spreadsheet. */
const periodCol = (g: Grain): Column => ({ label: g === 'day' ? 'Day' : g === 'week' ? 'Week starting' : cap(g), kind: g === 'day' || g === 'week' ? 'date' : 'text' })
const periodCell = (d: string, g: Grain): Cell =>
  g === 'day' || g === 'week' ? d.slice(0, 10) : g === 'month' ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : d.slice(0, 4)
const file = (name: string, r: Range) => `hwyl-${name}-${r.from}-to-${r.to}.csv`

/* ---------------- Sales by period ---------------- */
function salesReport(id: string, grain: Grain, title: string, preset: Preset, description: string, customStart?: ReportDef['customStart']): ReportDef {
  return {
    id, group: 'Sales', title, description, preset, customStart, period: 'range',
    async load({ businessId, range }) {
      const [ts, sum0] = await Promise.all([
        rpc<Record<string, unknown>[]>('sales_timeseries', { p_business: businessId, p_from: range.from, p_to: range.to, p_grain: grain }),
        rpc<Record<string, unknown>>('sales_summary', { p_business: businessId, p_from: range.from, p_to: range.to }),
      ])
      const s = (Array.isArray(sum0) ? sum0[0] : sum0) as Record<string, unknown>
      const rows: Cell[][] = (ts ?? []).map((r) => {
        const tx = n(r.transactions) ?? 0, net = n(r.net_sales) ?? 0
        return [periodCell(String(r.period), grain), tx, n(r.gross_sales), n(r.discounts), n(r.refunds), net, tx ? round2(net / tx) : null]
      })
      const tx = sum(rows, 1), net = sum(rows, 5)
      return {
        stats: [
          { label: 'Net sales', value: n(s?.net_sales), kind: 'peso' },
          { label: 'Transactions', value: n(s?.transactions), kind: 'num' },
          { label: 'Average sale', value: n(s?.avg_transaction), kind: 'peso' },
          { label: 'Taxes collected', value: n(s?.taxes), kind: 'peso', note: 'not café income' },
          { label: 'Tips', value: n(s?.tips), kind: 'peso', note: 'belong to staff' },
        ],
        tables: [{
          title: `Sales by ${grain}`, csvName: file(`sales-by-${grain}`, range),
          columns: [periodCol(grain), { label: 'Transactions', kind: 'num' }, { label: 'Gross sales', kind: 'peso' }, { label: 'Discounts', kind: 'peso' }, { label: 'Refunds', kind: 'peso' }, { label: 'Net sales', kind: 'peso' }, { label: 'Average sale', kind: 'peso', empty: '–' }],
          rows, totals: ['Total', tx, round2(sum(rows, 2)), round2(sum(rows, 3)), round2(sum(rows, 4)), round2(net), tx ? round2(net / tx) : null],
        }],
        notes: ['Net sales = gross sales − discounts − refunds. Cancelled receipts are excluded. Days follow Manila time.', 'Taxes and tips are listed separately and are not counted as café income.'],
      }
    },
  }
}

/* ---------------- Product performance ---------------- */
const productReport: ReportDef = {
  id: 'products', group: 'Sales', title: 'Product performance', description: 'Every item sold: quantity, sales, cost and profit per product.', preset: 'this_month', period: 'range',
  async load({ businessId, range }) {
    const data = await rpc<Record<string, unknown>[]>('product_performance', { p_business: businessId, p_from: range.from, p_to: range.to })
    const total = (data ?? []).reduce((a, r) => a + (n(r.net_sales) ?? 0), 0)
    const rows: Cell[][] = (data ?? []).map((r) => {
      const net = n(r.net_sales) ?? 0
      const cogs = (n(r.lines_without_cost) ?? 0) > 0 ? null : n(r.cogs)
      const gp = cogs === null ? null : round2(net - cogs)
      return [r.variant_name ? `${r.item_name} (${r.variant_name})` : String(r.item_name), String(r.category_name ?? 'Uncategorized'), n(r.qty_net), net, pct(net, total), cogs, gp, pct(gp, net)]
    }).sort((a, b) => (b[3] as number) - (a[3] as number))
    const missing = rows.filter((r) => r[5] === null).length
    const estimated = (data ?? []).filter((r) => (n(r.lines_estimated) ?? 0) > 0).length
    return {
      stats: [
        { label: 'Products sold', value: rows.length, kind: 'num' },
        { label: 'Net sales', value: round2(total), kind: 'peso' },
        { label: 'Best seller', value: rows[0] ? String(rows[0][0]) : null, kind: 'text' },
        { label: 'Products without a cost', value: missing, kind: 'num', note: missing ? 'profit not shown for these' : undefined },
        ...(estimated ? [{ label: 'Products with estimated cost', value: estimated, kind: 'num' as const, note: 'from today’s item cost' }] : []),
      ],
      tables: [{
        title: 'Products', csvName: file('product-performance', range),
        columns: [{ label: 'Product', kind: 'text' }, { label: 'Category', kind: 'text' }, { label: 'Qty sold (net)', kind: 'num' }, { label: 'Net sales', kind: 'peso' }, { label: 'Share of sales', kind: 'pct' }, { label: 'Cost of goods', kind: 'peso', empty: ND }, { label: 'Gross profit', kind: 'peso', empty: ND }, { label: 'Margin', kind: 'pct', empty: ND }],
        rows,
      }],
      notes: ['Cost of goods uses the item cost Loyverse recorded at each sale, so past reports don’t change when you update a cost later.', missing ? `${missing} product(s) have no cost in Loyverse, so their profit shows “Not enough data”.` : ''].filter(Boolean),
    }
  },
}

/* ---------------- Expenses ---------------- */
const expenseReport: ReportDef = {
  id: 'expenses', group: 'Money', title: 'Expense report', description: 'All expenses in the period, by category and type, paid and unpaid.', preset: 'this_month', period: 'range',
  async load({ businessId, range }) {
    const list = await fetchExpenses(businessId, range.from, range.to, 10000)
    const by = new Map<string, { cls: PlClass; total: number; count: number; unpaid: number }>()
    for (const e of list) {
      const k = e.expense_categories?.name ?? 'Uncategorized'
      const x = by.get(k) ?? { cls: e.expense_categories?.pl_class ?? 'operating', total: 0, count: 0, unpaid: 0 }
      x.total += e.amount; x.count++; if (e.payment_status === 'unpaid') x.unpaid += e.amount
      by.set(k, x)
    }
    const cls = (c: PlClass) => round2(list.filter((e) => (e.expense_categories?.pl_class ?? 'operating') === c).reduce((a, e) => a + e.amount, 0))
    const unpaid = list.filter((e) => e.payment_status === 'unpaid')
    const catRows: Cell[][] = [...by.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, v]) => [k, PL_CLASS[v.cls].short, v.count, round2(v.total), round2(v.unpaid)])
    return {
      stats: [
        { label: 'Total recorded', value: round2(list.reduce((a, e) => a + e.amount, 0)), kind: 'peso', note: `${list.length} expenses` },
        { label: 'Operating', value: cls('operating'), kind: 'peso', note: 'in profit' },
        { label: 'Stock purchases', value: cls('cogs_purchase'), kind: 'peso', note: 'cash out, not in profit' },
        { label: 'Equipment', value: cls('capital'), kind: 'peso', note: 'asset, not in profit' },
        { label: 'Unpaid', value: round2(unpaid.reduce((a, e) => a + e.amount, 0)), kind: 'peso', note: `${unpaid.length} bills` },
      ],
      tables: [
        { title: 'By category', csvName: file('expenses-by-category', range), columns: [{ label: 'Category', kind: 'text' }, { label: 'Type', kind: 'text' }, { label: 'Count', kind: 'num' }, { label: 'Total', kind: 'peso' }, { label: 'Unpaid', kind: 'peso' }], rows: catRows, totals: ['Total', '', sum(catRows, 2), round2(sum(catRows, 3)), round2(sum(catRows, 4))] },
        {
          title: 'All expenses', csvName: file('expenses', range),
          columns: [{ label: 'Date', kind: 'date' }, { label: 'Expense', kind: 'text' }, { label: 'Category', kind: 'text' }, { label: 'Type', kind: 'text' }, { label: 'Supplier', kind: 'text', empty: '' }, { label: 'Paid with', kind: 'text' }, { label: 'Status', kind: 'text' }, { label: 'Paid on', kind: 'date', empty: '' }, { label: 'Amount', kind: 'peso' }],
          rows: list.map((e) => [e.transaction_date, e.name, e.expense_categories?.name ?? 'Uncategorized', PL_CLASS[e.expense_categories?.pl_class ?? 'operating'].short, e.suppliers?.name ?? e.vendor_name, paymentMethodLabel(e.payment_method), e.payment_status === 'paid' ? 'Paid' : 'Unpaid', e.payment_date, e.amount]),
        },
      ],
      notes: ['Dated by when the cost was incurred (transaction date). The cash flow report uses the date each bill was paid.', 'Stock purchases and equipment are listed here but are not subtracted from profit (cost of goods comes from sales).'],
    }
  },
}

/* ---------------- Profit & loss ---------------- */
async function finSeries(businessId: string, range: Range, grain: Grain) {
  const data = await rpc<Record<string, unknown>[]>('financial_timeseries', { p_business: businessId, p_from: range.from, p_to: range.to, p_grain: grain })
  return (data ?? []).map((r) => ({ period: String(r.period), net: n(r.net_sales) ?? 0, cogs: n(r.cogs) ?? 0, gp: n(r.gross_profit), opex: n(r.operating_expenses) ?? 0, op: n(r.operating_profit), stock: n(r.stock_purchases) ?? 0, capital: n(r.capital) ?? 0, cin: n(r.cash_in) ?? 0, cout: n(r.cash_out) ?? 0 }))
}
const grainFor = (r: Range): Grain => { const d = (Date.parse(r.to) - Date.parse(r.from)) / 86400000; return d <= 45 ? 'day' : d <= 200 ? 'week' : d <= 1100 ? 'month' : 'year' }

const plReport: ReportDef = {
  id: 'pl', group: 'Money', title: 'Profit & loss', description: 'Accrual view: sales, cost of goods, expenses and profit, with a comparison period.', preset: 'this_month', period: 'range', compare: true,
  async load({ businessId, range, cmp }) {
    const [f, c] = await Promise.all([
      rpc<FinancialSummary>('financial_summary', { p_business: businessId, p_from: range.from, p_to: range.to }),
      cmp ? rpc<FinancialSummary>('financial_summary', { p_business: businessId, p_from: cmp.from, p_to: cmp.to }) : Promise.resolve(null),
    ])
    const grain = grainFor(range)
    const ts = await finSeries(businessId, range, grain)
    const line = (label: string, get: (x: FinancialSummary) => number | null): Cell[] => {
      const a = get(f), b = c ? get(c) : null
      return [label, a, b, a !== null && b !== null && b !== 0 ? round2(((a - b) / Math.abs(b)) * 100) : null]
    }
    const notes = ['Net profit is shown before income tax: HWYL doesn’t track tax, loan interest or depreciation.', 'Stock purchases aren’t subtracted again: their cost enters profit as cost of goods when items sell. Equipment is an asset, not an expense.']
    if ((f.cogs.estimated_lines ?? 0) > 0) notes.unshift(`Estimated: ${f.cogs.estimated_lines} item(s) sold had no cost in Loyverse; their cost was estimated from the item’s current cost.`)
    if (f.cogs.status === 'partial') notes.unshift(`Estimated: only ${f.cogs.coverage_pct}% of items sold have a cost in Loyverse.`)
    if (f.cogs.status === 'missing') notes.unshift('Items sold have no cost in Loyverse, so profit can’t be calculated.')
    if (!f.sources.expense_count) notes.unshift('No expenses recorded for these dates: operating profit will look too high.')
    return {
      stats: [
        { label: 'Net sales', value: f.sales.net_sales, kind: 'peso' },
        { label: 'Gross profit', value: f.profit.gross_profit, kind: 'peso', note: f.profit.estimated ? 'estimated' : undefined },
        { label: 'Operating profit', value: f.profit.operating_profit, kind: 'peso', note: f.profit.estimated ? 'estimated' : undefined },
        { label: 'Gross margin', value: f.profit.gross_margin_pct, kind: 'pct' },
        { label: 'Operating margin', value: f.profit.operating_margin_pct, kind: 'pct' },
      ],
      tables: [
        {
          title: 'Statement', csvName: file('profit-and-loss-statement', range),
          columns: [{ label: 'Line', kind: 'text' }, { label: 'This period', kind: 'peso', empty: ND }, { label: c ? 'Compared period' : 'Compared period (none)', kind: 'peso', empty: '–' }, { label: 'Change', kind: 'pct', empty: '–' }],
          rows: [
            line('Gross sales', (x) => x.sales.gross_sales), line('Less discounts', (x) => x.sales.discounts), line('Less refunds', (x) => x.sales.refunds),
            line('Net sales', (x) => x.sales.net_sales), line('Less cost of goods sold', (x) => x.cogs.amount), line('Gross profit', (x) => x.profit.gross_profit),
            line('Less operating expenses', (x) => x.expenses.operating), line('Operating profit', (x) => x.profit.operating_profit), line('Net profit (before tax)', (x) => x.profit.operating_profit),
            line('Not in profit: stock purchases', (x) => x.expenses.stock_purchases), line('Not in profit: equipment', (x) => x.expenses.capital),
            line('Kept separate: taxes collected', (x) => x.sales.taxes), line('Kept separate: tips', (x) => x.sales.tips),
          ],
        },
        {
          title: `By ${grain}`, csvName: file(`profit-and-loss-by-${grain}`, range),
          columns: [periodCol(grain), { label: 'Net sales', kind: 'peso' }, { label: 'Cost of goods', kind: 'peso', empty: ND }, { label: 'Gross profit', kind: 'peso', empty: ND }, { label: 'Operating expenses', kind: 'peso' }, { label: 'Operating profit', kind: 'peso', empty: ND }, { label: 'Margin', kind: 'pct', empty: ND }],
          rows: ts.map((r) => [periodCell(r.period, grain), r.net, r.gp === null ? null : r.cogs, r.gp, r.opex, r.op, pct(r.op, r.net)]),
        },
      ],
      notes,
    }
  },
}

/* ---------------- Cash flow ---------------- */
const cashReport: ReportDef = {
  id: 'cash', group: 'Money', title: 'Cash flow', description: 'Cash view: money actually received and paid out, on the day it moved.', preset: 'this_month', period: 'range', compare: true,
  async load({ businessId, range, cmp }) {
    const [f, c] = await Promise.all([
      rpc<FinancialSummary>('financial_summary', { p_business: businessId, p_from: range.from, p_to: range.to }),
      cmp ? rpc<FinancialSummary>('financial_summary', { p_business: businessId, p_from: cmp.from, p_to: cmp.to }) : Promise.resolve(null),
    ])
    const grain = grainFor(range)
    const ts = await finSeries(businessId, range, grain)
    let running = 0
    const line = (label: string, get: (x: FinancialSummary) => number): Cell[] => [label, get(f), c ? get(c) : null]
    return {
      stats: [
        { label: 'Cash in', value: f.cash.cash_in, kind: 'peso', note: f.cash.tips_included ? 'includes tips' : undefined },
        { label: 'Cash out', value: f.cash.cash_out, kind: 'peso' },
        { label: 'Net cash flow', value: f.cash.net_cash_flow, kind: 'peso' },
        { label: 'Unpaid bills (not yet out)', value: f.expenses.unpaid, kind: 'peso', note: `${f.expenses.unpaid_count} bills` },
      ],
      tables: [
        {
          title: 'Cash summary', csvName: file('cash-flow-summary', range),
          columns: [{ label: 'Line', kind: 'text' }, { label: 'This period', kind: 'peso' }, { label: 'Compared period', kind: 'peso', empty: '–' }],
          rows: [line('Cash received from customers', (x) => x.cash.cash_in), line('of which tips (belong to staff)', (x) => x.cash.tips_included), line('Running costs paid', (x) => x.cash.out_operating), line('Stock paid for', (x) => x.cash.out_stock), line('Equipment paid for', (x) => x.cash.out_capital), line('Net cash flow', (x) => x.cash.net_cash_flow)],
        },
        {
          title: `By ${grain}`, csvName: file(`cash-flow-by-${grain}`, range),
          columns: [periodCol(grain), { label: 'Cash in', kind: 'peso' }, { label: 'Cash out', kind: 'peso' }, { label: 'Net cash', kind: 'peso' }, { label: 'Running total', kind: 'peso' }],
          rows: ts.map((r) => { const net = round2(r.cin - r.cout); running = round2(running + net); return [periodCell(r.period, grain), r.cin, r.cout, net, running] }),
        },
      ],
      notes: ['Cash in = customer payments minus refunds paid back, by sale day. Cash out = bills marked paid, by the date they were paid.', 'The running total starts at ₱0 on the first day of the report: HWYL doesn’t know your bank balance.'],
    }
  },
}

/* ---------------- Inventory ---------------- */
const inventoryReport: ReportDef = {
  id: 'inventory', group: 'Stock', title: 'Inventory report', description: 'Stock on hand and its value now, plus what was bought, used and wasted in the period.', preset: 'this_month', period: 'range',
  async load({ businessId, range }) {
    const [items, mv] = await Promise.all([
      supabase.from('inventory_item_status').select('*').eq('business_id', businessId).eq('is_active', true).order('name'),
      supabase.from('inventory_movements').select('item_id, movement_type, quantity, total_cost').eq('business_id', businessId)
        .gte('movement_date', new Date(`${range.from}T00:00:00+08:00`).toISOString()).lt('movement_date', new Date(`${addDays(range.to, 1)}T00:00:00+08:00`).toISOString()).limit(20000),
    ])
    if (items.error) throw items.error
    if (mv.error) throw mv.error
    const agg = (id: string, types: string[]) => round2((mv.data ?? []).filter((m) => m.item_id === id && types.includes(m.movement_type)).reduce((a, m) => a + Number(m.quantity), 0))
    const list = items.data ?? []
    const rows: Cell[][] = list.map((i) => [i.name, cap(i.category), i.unit, n(i.current_stock), n(i.minimum_stock), i.stock_status === 'out_of_stock' ? 'Out of stock' : cap(i.stock_status), n(i.purchase_price), n(i.stock_value),
      agg(i.id, ['purchase', 'opening']), -agg(i.id, ['usage', 'sale_deduction']), -agg(i.id, ['waste', 'spoilage']), agg(i.id, ['count', 'adjustment']), i.last_count_date])
    const value = list.reduce((a, i) => a + (n(i.stock_value) ?? 0), 0)
    const wasteCost = round2((mv.data ?? []).filter((m) => ['waste', 'spoilage'].includes(m.movement_type)).reduce((a, m) => a + Math.abs(Number(m.total_cost ?? 0)), 0))
    const purchCost = round2((mv.data ?? []).filter((m) => m.movement_type === 'purchase').reduce((a, m) => a + Number(m.total_cost ?? 0), 0))
    return {
      stats: [
        { label: 'Stock value now', value: list.length ? round2(value) : null, kind: 'peso', note: list.some((i) => i.purchase_price === null) ? 'items without a cost excluded' : undefined },
        { label: 'Low or out of stock', value: list.filter((i) => ['low', 'out_of_stock'].includes(i.stock_status)).length, kind: 'num' },
        { label: 'Bought in period', value: purchCost, kind: 'peso' },
        { label: 'Waste & spoilage in period', value: wasteCost, kind: 'peso', note: 'at recorded cost' },
      ],
      tables: [{
        title: 'Items', csvName: file('inventory', range),
        columns: [{ label: 'Item', kind: 'text' }, { label: 'Category', kind: 'text' }, { label: 'Unit', kind: 'text' }, { label: 'On hand now', kind: 'num' }, { label: 'Alert at', kind: 'num' }, { label: 'Status', kind: 'text' }, { label: 'Cost / unit', kind: 'peso', empty: 'no cost' }, { label: 'Value now', kind: 'peso', empty: ND },
          { label: 'Bought', kind: 'num' }, { label: 'Used / sold', kind: 'num' }, { label: 'Wasted', kind: 'num' }, { label: 'Count & adjust.', kind: 'num' }, { label: 'Last count', kind: 'date', empty: 'never' }],
        rows,
      }],
      notes: ['“On hand” and “Value now” are today’s recorded stock. The movement columns cover only the selected dates.', 'Recorded stock is what was entered (purchases, counts, waste, adjustments, and sale deductions only if switched on), not a physical check. “Count & adjust.” shows corrections from physical counts.'],
    }
  },
}

/* ---------------- Personal: task completion ---------------- */
const taskReport: ReportDef = {
  id: 'tasks', group: 'Personal', title: 'Task completion', description: 'Your tasks due in the period: done on time, done late, carried over or missed.', preset: 'last_30', period: 'range',
  async load({ userId, range }) {
    const { data, error } = await supabase.from('task_occurrences').select('original_due_date, active_date, status, carryover_count, completed_on, personal_tasks(title, category, priority)')
      .eq('user_id', userId).gte('original_due_date', range.from).lte('original_due_date', range.to).order('original_due_date').limit(20000)
    if (error) throw error
    type Occ = { original_due_date: string; status: string; carryover_count: number; completed_on: string | null; personal_tasks: { title: string; category: string; priority: string } | null }
    const occ = (data ?? []) as unknown as Occ[]
    const done = occ.filter((o) => o.status === 'completed')
    const onTime = done.filter((o) => o.completed_on && o.completed_on <= o.original_due_date)
    const group = (key: (o: Occ) => string) => {
      const m = new Map<string, Occ[]>()
      for (const o of occ) m.set(key(o), [...(m.get(key(o)) ?? []), o])
      return [...m.entries()]
    }
    const row = (label: string, l: Occ[]): Cell[] => {
      const d = l.filter((o) => o.status === 'completed')
      const real = l.filter((o) => o.status !== 'cancelled')
      return [label, l.length, d.length, d.filter((o) => o.completed_on && o.completed_on <= o.original_due_date).length, l.filter((o) => o.status === 'missed').length, l.filter((o) => o.status === 'pending').length, l.filter((o) => o.carryover_count > 0).length, pct(d.length, real.length)]
    }
    const cols: Column[] = [{ label: '', kind: 'text' }, { label: 'Due', kind: 'num' }, { label: 'Done', kind: 'num' }, { label: 'On time', kind: 'num' }, { label: 'Missed', kind: 'num' }, { label: 'Still open', kind: 'num' }, { label: 'Carried over', kind: 'num' }, { label: 'Completion rate', kind: 'pct', empty: '–' }]
    const real = occ.filter((o) => o.status !== 'cancelled')
    return {
      stats: [
        { label: 'Tasks due', value: occ.length, kind: 'num' },
        { label: 'Completion rate', value: pct(done.length, real.length), kind: 'pct', note: 'cancelled excluded' },
        { label: 'Done on time', value: pct(onTime.length, done.length), kind: 'pct', note: 'of completed' },
        { label: 'Carried over at least once', value: occ.filter((o) => o.carryover_count > 0).length, kind: 'num' },
        { label: 'Missed', value: occ.filter((o) => o.status === 'missed').length, kind: 'num' },
      ],
      tables: [
        { title: 'By category', csvName: file('tasks-by-category', range), columns: [{ ...cols[0], label: 'Category' }, ...cols.slice(1)], rows: group((o) => cap(o.personal_tasks?.category ?? 'personal')).map(([k, l]) => row(k, l)) },
        { title: 'By day', csvName: file('tasks-by-day', range), columns: [{ ...cols[0], label: 'Day', kind: 'date' }, ...cols.slice(1)], rows: group((o) => o.original_due_date).map(([k, l]) => row(k, l)) },
        {
          title: 'All tasks', csvName: file('tasks', range),
          columns: [{ label: 'Due', kind: 'date' }, { label: 'Task', kind: 'text' }, { label: 'Category', kind: 'text' }, { label: 'Priority', kind: 'text' }, { label: 'Status', kind: 'text' }, { label: 'Done on', kind: 'date', empty: '' }, { label: 'Times carried over', kind: 'num' }],
          rows: occ.map((o) => [o.original_due_date, o.personal_tasks?.title ?? '', cap(o.personal_tasks?.category ?? ''), cap(o.personal_tasks?.priority ?? ''), cap(o.status), o.completed_on, o.carryover_count]),
        },
      ],
      notes: ['Tasks are counted on the day they were first due, so a task carried over from Monday to Wednesday counts once, on Monday.', 'Only your own tasks are included.'],
    }
  },
}

/* ---------------- Personal: goals ---------------- */
const goalReport: ReportDef = {
  id: 'goals', group: 'Personal', title: 'Goal progress', description: 'Where each of your goals stands today, and whether it’s on track for its target date.', preset: 'this_year', period: 'none',
  async load({ userId }) {
    const { data, error } = await supabase.from('personal_goal_progress').select('*').eq('user_id', userId).order('target_date', { ascending: true, nullsFirst: false })
    if (error) throw error
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
    const rows: Cell[][] = (data ?? []).map((g) => {
      const p = n(g.progress_percent)
      let pace: string | null = null
      if (g.status === 'completed') pace = 'Done'
      else if (g.status === 'abandoned' || g.status === 'on_hold') pace = cap(g.status)
      else if (p !== null && g.start_date && g.target_date && g.target_date > g.start_date) {
        const expected = Math.min(100, Math.max(0, ((Date.parse(today) - Date.parse(g.start_date)) / (Date.parse(g.target_date) - Date.parse(g.start_date))) * 100))
        pace = g.target_date < today ? 'Past target date' : p >= expected - 5 ? 'On track' : 'Behind'
      }
      return [g.title, cap(g.category), cap(g.status), g.start_date, g.target_date, p, g.progress_mode === 'value' ? `${n(g.current_value)} / ${n(g.target_value)} ${g.unit ?? ''}`.trim() : g.progress_mode === 'milestones' ? `${g.milestones_completed} / ${g.milestones_total} milestones` : 'manual', pace]
    })
    const active = (data ?? []).filter((g) => g.status === 'in_progress' || g.status === 'not_started')
    return {
      stats: [
        { label: 'Goals', value: rows.length, kind: 'num' },
        { label: 'In progress', value: active.length, kind: 'num' },
        { label: 'Completed', value: (data ?? []).filter((g) => g.status === 'completed').length, kind: 'num' },
        { label: 'Behind schedule', value: rows.filter((r) => r[7] === 'Behind').length, kind: 'num' },
      ],
      tables: [{
        title: 'Goals', csvName: `hwyl-goal-progress-${today}.csv`,
        columns: [{ label: 'Goal', kind: 'text' }, { label: 'Category', kind: 'text' }, { label: 'Status', kind: 'text' }, { label: 'Started', kind: 'date', empty: '–' }, { label: 'Target date', kind: 'date', empty: '–' }, { label: 'Progress', kind: 'pct', empty: ND }, { label: 'Measure', kind: 'text' }, { label: 'Pace', kind: 'text', empty: 'needs start & target dates' }],
        rows,
      }],
      notes: ['“On track” compares your progress with how much of the time between the start and target dates has passed (within 5 points).', 'A milestone goal with no milestones shows “Not enough data”.'],
    }
  },
}

export const REPORTS: ReportDef[] = [
  salesReport('sales-daily', 'day', 'Daily sales', 'this_month', 'Sales for each day: transactions, discounts, refunds and net sales.'),
  salesReport('sales-weekly', 'week', 'Weekly sales', 'custom', 'Sales week by week (weeks start on Monday).', (t) => ({ from: addDays(t, -83), to: t })),
  salesReport('sales-monthly', 'month', 'Monthly sales', 'this_year', 'Sales month by month.'),
  salesReport('sales-annual', 'year', 'Annual sales', 'custom', 'Sales year by year.', (t) => ({ from: `${Number(t.slice(0, 4)) - 4}-01-01`, to: t })),
  productReport,
  plReport,
  cashReport,
  expenseReport,
  inventoryReport,
  taskReport,
  goalReport,
]
