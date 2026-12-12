import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, Download, Info, Scale, Wallet } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { downloadCsv, toCsv } from '../lib/csv'
import CharacterHeader from '../components/CharacterHeader'
import PeriodPicker, { usePeriod } from '../components/PeriodPicker'
import { ErrorState, LoadingState } from '../components/States'
import TargetCard from '../sales/TargetCard'
import { autoGrain, fmtRange, periodLabel, type Grain } from '../sales/periods'
import { useFinancialSummary, type FinancialSummary } from './financial'
import { ChartTip, GAIN, GRID, LOSS, MUTED, SERIES, axisPeso, legendText, num } from './chartKit'

interface Row {
  period: string; net_sales: number; cogs: number; cogs_lines: number; cogs_missing_lines: number; cogs_estimated_lines?: number; transactions: number
  operating_expenses: number; stock_purchases: number; capital: number; gross_profit: number | null; operating_profit: number | null
  cash_in: number; cash_out: number
}
const ND = 'Not enough data'
const peso = (v: number | null | undefined) => (v === null || v === undefined ? ND : formatPeso(v))
const pct = (v: number | null | undefined) => (v === null || v === undefined ? ND : `${Number(v).toFixed(1)}%`)
const margin = (p: number | null, s: number) => (p === null || !s ? null : (p / s) * 100)

function change(now: number | null | undefined, before: number | null | undefined, invert = false) {
  if (now === null || now === undefined || before === null || before === undefined) return null
  if (before === 0) return <span className="text-xs text-sepia">{now === 0 ? 'no change' : 'none before'}</span>
  const p = ((now - before) / Math.abs(before)) * 100
  const good = invert ? p < 0 : p > 0
  return <span className={`text-xs font-bold ${Math.abs(p) < 0.5 ? 'text-sepia' : good ? 'text-leaf' : 'text-alert'}`}>{p >= 0 ? '+' : ''}{p.toFixed(1)}%</span>
}

function Kpi({ label, value, help, delta, tone = 'text-espresso', note }: { label: string; value: string; help: string; delta?: React.ReactNode; tone?: string; note?: React.ReactNode }) {
  return (
    <div className="card min-w-0 p-4" title={help}>
      <div className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-sepia">{label}<Info className="h-3 w-3 opacity-60" aria-label={help} /></div>
      <div className={`mt-1 break-words font-display text-2xl leading-tight ${value === ND ? 'text-sepia !text-lg' : tone}`} title={value}>{value}</div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-sepia">{note}{delta}</div>
    </div>
  )
}

const tone = (v: number | null) => (v === null ? 'text-sepia' : v >= 0 ? 'text-leaf' : 'text-alert')

/** P&L statement rows with an optional comparison column. */
function Statement({ rows }: { rows: { label: string; cur: number | null; cmp?: number | null; strong?: boolean; indent?: boolean; minus?: boolean; note?: string }[] }) {
  const hasCmp = rows.some((r) => r.cmp !== undefined)
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-latte text-left text-xs uppercase tracking-wide text-sepia">
          <th className="py-2 font-bold">Line</th><th className="py-2 text-right font-bold">This period</th>
          {hasCmp && <><th className="py-2 text-right font-bold">Compared</th><th className="py-2 text-right font-bold">Change</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className={`border-b border-latte/60 ${r.strong ? 'bg-cream/50 font-bold' : ''}`}>
            <td className={`py-2 ${r.indent ? 'pl-5 text-roast' : 'text-espresso'}`}>
              {r.minus && <span className="text-sepia">less </span>}{r.label}
              {r.note && <div className="text-[11px] font-normal text-sepia">{r.note}</div>}
            </td>
            <td className={`py-2 text-right tabular-nums ${r.cur === null ? 'text-sepia' : ''}`}>{peso(r.cur)}</td>
            {hasCmp && <><td className="py-2 text-right tabular-nums text-sepia">{r.cmp === undefined ? '' : peso(r.cmp)}</td>
              <td className="py-2 text-right">{change(r.cur, r.cmp ?? null, r.minus)}</td></>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Warnings({ f }: { f: FinancialSummary }) {
  const w: { text: string; link?: { to: string; label: string } }[] = []
  if (!f.sources.has_sales_history) w.push({ text: f.sources.loyverse_status === 'connected' ? 'No sales imported yet: run a sync from Bea’s page.' : 'Loyverse isn’t connected, so there are no sales to measure.', link: { to: '/settings', label: 'Settings' } })
  else if (f.sales.transactions === 0) w.push({ text: 'No sales recorded in these dates.' })
  if (f.cogs.status === 'missing') w.push({ text: 'Items sold have no cost in Loyverse, so cost of goods and profit can’t be calculated. Add a cost to each item in Loyverse.' })
  if ((f.cogs.estimated_lines ?? 0) > 0) w.push({ text: `${f.cogs.estimated_lines} item${f.cogs.estimated_lines === 1 ? '' : 's'} sold had no cost in Loyverse, so their cost (${formatPeso(f.cogs.estimated_amount ?? 0)}) is estimated from today’s item costs. Profit is marked “estimated”.`, link: { to: '/reports', label: 'Manage estimates' } })
  if (f.cogs.status === 'partial') w.push({ text: `Only ${f.cogs.coverage_pct}% of items sold have a cost in Loyverse, so profit is an estimate (it will look higher than reality).` })
  if (!f.sources.expense_count) w.push({ text: 'No expenses recorded for these dates. Operating profit will look too high until Lito records them.', link: { to: '/expenses', label: 'Lito’s expenses' } })
  if (f.expenses.unpaid_count) w.push({ text: `${f.expenses.unpaid_count} unpaid bill${f.expenses.unpaid_count === 1 ? '' : 's'} (${formatPeso(f.expenses.unpaid)}) count as expenses in profit but haven’t left the bank yet.` })
  if (!w.length) return null
  return (
    <div className="card space-y-1.5 border-amber/60 bg-amber/10 p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-roast"><AlertTriangle className="h-4 w-4" /> Before you trust these numbers</div>
      <ul className="space-y-1 pl-6 text-sm text-roast">
        {w.map((x) => <li key={x.text} className="list-disc">{x.text} {x.link && <Link className="font-bold underline" to={x.link.to}>{x.link.label}</Link>}</li>)}
      </ul>
    </div>
  )
}

export default function GMPage() {
  const { business } = useBusiness()
  const period = usePeriod('this_month')
  const { range, cmp } = period
  const [view, setView] = useState<'accrual' | 'cash'>('accrual')
  const [grainChoice, setGrainChoice] = useState<Grain | 'auto'>('auto')
  const grain: Grain = grainChoice === 'auto' ? autoGrain(range) : grainChoice
  const valid = range.from && range.to && range.from <= range.to

  const fin = useFinancialSummary(range, cmp)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!valid) return
    try {
      const { data, error } = await supabase.rpc('financial_timeseries', { p_business: business.id, p_from: range.from, p_to: range.to, p_grain: grain })
      if (error) throw error
      setErr(null); setRows(((data ?? []) as Record<string, unknown>[]).map((r) => num<Row>(r)))
    } catch (e) { setErr(errorMessage(e)) }
  }, [business.id, range.from, range.to, grain, valid])
  useEffect(() => { setRows(null); load() }, [load])
  useDataChanged(load)

  const chart = useMemo(() => (rows ?? []).map((r) => ({
    label: periodLabel(r.period, grain),
    'Net sales': r.net_sales,
    'Costs (goods + operating)': r.cogs + r.operating_expenses,
    'Operating profit': r.operating_profit,
    'Gross margin': margin(r.gross_profit, r.net_sales),
    'Operating margin': margin(r.operating_profit, r.net_sales),
    'Cash in': r.cash_in, 'Cash out': r.cash_out, 'Net cash': r.cash_in - r.cash_out,
  })), [rows, grain])
  const maxOf = (...keys: string[]) => Math.max(0, ...chart.flatMap((c) => keys.map((k) => Math.abs(Number((c as Record<string, unknown>)[k]) || 0))))

  const f = fin.data?.cur
  const c = fin.data?.cmp
  const netProfitNote = 'HWYL doesn’t track income tax, loan interest or depreciation, so net profit here equals operating profit. Ask your accountant for the after-tax figure.'

  function exportPL() {
    if (!rows) return
    downloadCsv(`hwyl-profit-and-loss-${range.from}-to-${range.to}.csv`, toCsv(
      ['Period', 'Net sales', 'Cost of goods', 'Gross profit', 'Gross margin %', 'Operating expenses', 'Operating profit', 'Operating margin %', 'Stock purchases (not in profit)', 'Equipment (not in profit)', 'Transactions', 'Items sold without cost', 'Items with estimated cost'],
      rows.map((r) => [r.period, r.net_sales, r.cogs, r.gross_profit ?? ND, margin(r.gross_profit, r.net_sales)?.toFixed(1) ?? ND, r.operating_expenses, r.operating_profit ?? ND, margin(r.operating_profit, r.net_sales)?.toFixed(1) ?? ND, r.stock_purchases, r.capital, r.transactions, r.cogs_missing_lines, r.cogs_estimated_lines ?? 0]),
    ))
  }
  function exportCash() {
    if (!rows) return
    downloadCsv(`hwyl-cash-flow-${range.from}-to-${range.to}.csv`, toCsv(
      ['Period', 'Cash in (payments received)', 'Cash out (bills paid)', 'Net cash flow'],
      rows.map((r) => [r.period, r.cash_in, r.cash_out, Math.round((r.cash_in - r.cash_out) * 100) / 100]),
    ))
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <CharacterHeader role="gm" fallbackName="Ramon" roleTitle="General Manager" title="Business overview"
        subtitle="Is the café making money? Profit on paper and cash in the bank, side by side." />

      <PeriodPicker {...period} />

      {fin.error && <ErrorState message={fin.error} onRetry={fin.reload} />}
      {!fin.error && !f && <LoadingState label="Adding it all up…" />}

      {f && (
        <>
          <Warnings f={f} />

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex rounded-xl border border-latte bg-white p-0.5" role="tablist" aria-label="View">
              <button role="tab" aria-selected={view === 'accrual'} onClick={() => setView('accrual')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${view === 'accrual' ? 'bg-maroon text-cream' : 'text-roast'}`}><Scale className="h-4 w-4" /> Profit (accrual)</button>
              <button role="tab" aria-selected={view === 'cash'} onClick={() => setView('cash')} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${view === 'cash' ? 'bg-maroon text-cream' : 'text-roast'}`}><Wallet className="h-4 w-4" /> Cash flow</button>
            </div>
            <p className="text-xs text-sepia">
              {view === 'accrual' ? 'Accrual: sales and costs counted on the day they happen, paid or not.' : 'Cash: money that actually came in and went out, on the day it moved.'}
            </p>
          </div>

          {view === 'accrual' ? (
            <>
              <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-4">
                <Kpi label="Net sales" value={peso(f.sales.net_sales)} help="Gross sales − discounts − refunds, from Loyverse" delta={change(f.sales.net_sales, c?.sales.net_sales)} />
                <Kpi label="Gross profit" value={peso(f.profit.gross_profit)} help="Net sales − cost of goods sold" tone={tone(f.profit.gross_profit)}
                  note={f.profit.estimated && f.profit.gross_profit !== null ? <span className="rounded bg-amber/20 px-1 font-bold text-roast">estimated</span> : undefined} delta={change(f.profit.gross_profit, c?.profit.gross_profit)} />
                <Kpi label="Operating profit" value={peso(f.profit.operating_profit)} help="Gross profit − operating expenses" tone={tone(f.profit.operating_profit)}
                  note={f.profit.estimated && f.profit.operating_profit !== null ? <span className="rounded bg-amber/20 px-1 font-bold text-roast">estimated</span> : undefined} delta={change(f.profit.operating_profit, c?.profit.operating_profit)} />
                <Kpi label="Net profit" value={peso(f.profit.operating_profit)} help={netProfitNote} tone={tone(f.profit.operating_profit)} note="before tax" />
                <Kpi label="Cost of goods" value={peso(f.cogs.amount)} help="What the items sold cost you, recorded by Loyverse at each sale" delta={change(f.cogs.amount, c?.cogs.amount, true)}
                  note={f.cogs.status === 'partial' ? `${f.cogs.coverage_pct}% of items have a cost` : undefined} />
                <Kpi label="Operating expenses" value={peso(f.expenses.operating)} help="Rent, salaries, utilities and other running costs (Lito’s records). Stock purchases and equipment are not included." delta={change(f.expenses.operating, c?.expenses.operating, true)} />
                <Kpi label="Gross margin" value={pct(f.profit.gross_margin_pct)} help="Gross profit ÷ net sales" />
                <Kpi label="Operating margin" value={pct(f.profit.operating_margin_pct)} help="Operating profit ÷ net sales" tone={tone(f.profit.operating_margin_pct)} />
              </div>

              <section className="card p-4">
                <h2 className="font-display text-lg text-maroon">Profit &amp; loss · {fmtRange(range)}</h2>
                <Statement rows={[
                  { label: 'Gross sales', cur: f.sales.gross_sales, cmp: c?.sales.gross_sales },
                  { label: 'Discounts', cur: f.sales.discounts, cmp: c?.sales.discounts, indent: true, minus: true },
                  { label: 'Refunds', cur: f.sales.refunds, cmp: c?.sales.refunds, indent: true, minus: true },
                  { label: 'Net sales', cur: f.sales.net_sales, cmp: c?.sales.net_sales, strong: true },
                  { label: 'Cost of goods sold', cur: f.cogs.amount, cmp: c?.cogs.amount, minus: true, indent: true, note: 'From Loyverse item costs. Stock purchases are not subtracted again.' },
                  { label: 'Gross profit', cur: f.profit.gross_profit, cmp: c?.profit.gross_profit, strong: true },
                  { label: 'Operating expenses', cur: f.expenses.operating, cmp: c?.expenses.operating, minus: true, indent: true },
                  { label: 'Operating profit', cur: f.profit.operating_profit, cmp: c?.profit.operating_profit, strong: true },
                  { label: 'Net profit (before tax)', cur: f.profit.operating_profit, cmp: c?.profit.operating_profit, strong: true, note: netProfitNote },
                ]} />
                <div className="mt-3 grid gap-2 text-xs text-sepia md:grid-cols-3">
                  <p><b className="text-roast">Not in profit:</b> stock purchases {formatPeso(f.expenses.stock_purchases)}: the cost reaches profit when the item is sold (cost of goods).</p>
                  <p><b className="text-roast">Not in profit:</b> equipment {formatPeso(f.expenses.capital)}: it’s an asset the café keeps, not a running cost.</p>
                  <p><b className="text-roast">Kept separate:</b> tips {formatPeso(f.sales.tips)} and taxes collected {formatPeso(f.sales.taxes)} aren’t café income.</p>
                </div>
              </section>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-4">
                <Kpi label="Cash in" value={formatPeso(f.cash.cash_in)} help="Payments customers made (cash, card, e-wallet), minus refunds paid back" delta={change(f.cash.cash_in, c?.cash.cash_in)}
                  note={f.cash.tips_included ? `incl. ${formatPeso(f.cash.tips_included)} tips` : undefined} />
                <Kpi label="Cash out" value={formatPeso(f.cash.cash_out)} help="Bills marked paid, on the date they were paid" delta={change(f.cash.cash_out, c?.cash.cash_out, true)} />
                <Kpi label="Net cash flow" value={formatPeso(f.cash.net_cash_flow)} help="Cash in − cash out" tone={tone(f.cash.net_cash_flow)} delta={change(f.cash.net_cash_flow, c?.cash.net_cash_flow)} />
                <Kpi label="Unpaid bills" value={formatPeso(f.expenses.unpaid)} help="Expenses in this period that haven’t been paid yet: cash that will still go out" note={`${f.expenses.unpaid_count} bill${f.expenses.unpaid_count === 1 ? '' : 's'}`} />
              </div>
              <section className="card p-4">
                <h2 className="font-display text-lg text-maroon">Cash flow · {fmtRange(range)}</h2>
                <Statement rows={[
                  { label: 'Cash received from customers', cur: f.cash.cash_in, cmp: c?.cash.cash_in, strong: true, note: f.cash.tips_included ? `Includes ${formatPeso(f.cash.tips_included)} tips that belong to staff.` : undefined },
                  { label: 'Running costs paid', cur: f.cash.out_operating, cmp: c?.cash.out_operating, indent: true, minus: true },
                  { label: 'Stock paid for', cur: f.cash.out_stock, cmp: c?.cash.out_stock, indent: true, minus: true },
                  { label: 'Equipment paid for', cur: f.cash.out_capital, cmp: c?.cash.out_capital, indent: true, minus: true },
                  { label: 'Net cash flow', cur: f.cash.net_cash_flow, cmp: c?.cash.net_cash_flow, strong: true },
                ]} />
              </section>
            </>
          )}

          <section className="card p-4">
            <h2 className="flex items-center gap-2 font-display text-lg text-maroon"><Info className="h-4 w-4" /> Why profit and cash differ</h2>
            <ul className="mt-2 grid gap-2 text-sm text-roast md:grid-cols-2">
              <li><b>Profit (operating):</b> {peso(f.profit.operating_profit)} · <b>Net cash flow:</b> {formatPeso(f.cash.net_cash_flow)}</li>
              <li>Stock bought ({formatPeso(f.cash.out_stock)} paid) leaves cash now, but reaches profit only as cost of goods when sold.</li>
              <li>Equipment paid ({formatPeso(f.cash.out_capital)}) reduces cash, not profit.</li>
              <li>Unpaid bills ({formatPeso(f.expenses.unpaid)}) reduce profit now, cash later. Bills paid now for older dates do the opposite.</li>
            </ul>
          </section>
        </>
      )}

      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg text-maroon">Trends</h2>
          <div className="flex rounded-xl border border-latte bg-white p-0.5 text-xs font-bold" role="group" aria-label="Group by">
            {(['auto', 'day', 'week', 'month', 'year'] as const).map((g) => (
              <button key={g} onClick={() => setGrainChoice(g)} aria-pressed={grainChoice === g} className={`rounded-lg px-3 py-1 ${grainChoice === g ? 'bg-maroon text-cream' : 'text-roast'}`}>{g === 'auto' ? 'Auto' : g[0].toUpperCase() + g.slice(1)}</button>
            ))}
          </div>
        </div>
        {err && <ErrorState message={err} onRetry={load} />}
        {!err && !rows && <LoadingState label="Drawing the trend…" />}
        {rows && view === 'accrual' && (
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <figure>
              <figcaption className="text-sm font-bold text-roast">Sales vs costs</figcaption>
              <div className="h-60"><ResponsiveContainer>
                <LineChart data={chart} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={16} />
                  <YAxis tickFormatter={axisPeso(maxOf('Net sales', 'Costs (goods + operating)'))} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={58} />
                  <Tooltip content={<ChartTip />} />
                  <Legend verticalAlign="top" align="right" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                  <Line type="monotone" dataKey="Net sales" stroke={SERIES.first} strokeWidth={2} dot={chart.length <= 31 ? { r: 3, fill: SERIES.first, stroke: '#fff', strokeWidth: 2 } : false} />
                  <Line type="monotone" dataKey="Costs (goods + operating)" stroke={SERIES.second} strokeWidth={2} dot={chart.length <= 31 ? { r: 3, fill: SERIES.second, stroke: '#fff', strokeWidth: 2 } : false} />
                </LineChart>
              </ResponsiveContainer></div>
            </figure>
            <figure>
              <figcaption className="text-sm font-bold text-roast">Operating profit <span className="font-normal text-sepia">(green = profit, red = loss; gaps = not enough data)</span></figcaption>
              <div className="h-60"><ResponsiveContainer>
                <BarChart data={chart} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={16} />
                  <YAxis tickFormatter={axisPeso(maxOf('Operating profit'))} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={58} />
                  <ReferenceLine y={0} stroke={MUTED} />
                  <Tooltip content={<ChartTip />} cursor={{ fill: 'rgba(176,122,69,0.08)' }} />
                  <Bar dataKey="Operating profit" radius={[4, 4, 4, 4]} maxBarSize={28}>
                    {chart.map((d, i) => <Cell key={i} fill={(d['Operating profit'] ?? 0) >= 0 ? GAIN : LOSS} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer></div>
            </figure>
            <figure className="lg:col-span-2">
              <figcaption className="text-sm font-bold text-roast">Margins</figcaption>
              <div className="h-52"><ResponsiveContainer>
                <LineChart data={chart} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={16} />
                  <YAxis tickFormatter={(v: number) => `${v}%`} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={48} />
                  <ReferenceLine y={0} stroke={MUTED} />
                  <Tooltip content={<ChartTip unit="pct" />} />
                  <Legend verticalAlign="top" align="right" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                  <Line type="monotone" dataKey="Gross margin" stroke={SERIES.first} strokeWidth={2} connectNulls={false} dot={false} />
                  <Line type="monotone" dataKey="Operating margin" stroke={SERIES.third} strokeWidth={2} connectNulls={false} dot={false} />
                </LineChart>
              </ResponsiveContainer></div>
            </figure>
          </div>
        )}
        {rows && view === 'cash' && (
          <figure className="mt-3">
            <figcaption className="text-sm font-bold text-roast">Cash in vs cash out</figcaption>
            <div className="h-64"><ResponsiveContainer>
              <LineChart data={chart} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={16} />
                <YAxis tickFormatter={axisPeso(maxOf('Cash in', 'Cash out'))} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={58} />
                <Tooltip content={<ChartTip />} />
                <Legend verticalAlign="top" align="right" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                <Line type="monotone" dataKey="Cash in" stroke={SERIES.first} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="Cash out" stroke={SERIES.second} strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer></div>
          </figure>
        )}
      </section>

      {rows && (
        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg text-maroon">Summary by {grain}</h2>
            <div className="flex gap-2">
              <button className="btn-ghost border border-latte !py-1.5 text-sm" onClick={exportPL}><Download className="h-4 w-4" /> Profit &amp; loss CSV</button>
              <button className="btn-ghost border border-latte !py-1.5 text-sm" onClick={exportCash}><Download className="h-4 w-4" /> Cash flow CSV</button>
            </div>
          </div>
          <div className="mt-2 max-h-[460px] overflow-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-latte text-right text-xs uppercase tracking-wide text-sepia">
                  <th className="py-2 text-left">Period</th><th>Net sales</th><th>Cost of goods</th><th>Gross profit</th><th>Op. expenses</th><th>Op. profit</th><th>Margin</th><th>Cash in</th><th>Cash out</th><th>Net cash</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr key={r.period} className="border-b border-latte/60 text-right tabular-nums">
                    <td className="py-1.5 text-left font-bold text-espresso">{periodLabel(r.period, grain)}</td>
                    <td>{formatPeso(r.net_sales)}</td>
                    <td className={r.gross_profit === null ? 'text-sepia' : ''}>{r.gross_profit === null ? (r.net_sales ? ND : '–') : formatPeso(r.cogs)}</td>
                    <td className={r.gross_profit === null ? 'text-sepia' : ''}>{r.gross_profit === null ? (r.net_sales ? ND : '–') : formatPeso(r.gross_profit)}{r.gross_profit !== null && (r.cogs_missing_lines > 0 || (r.cogs_estimated_lines ?? 0) > 0) && <span className="ml-1 rounded bg-amber/20 px-1 text-[10px] font-bold text-roast" title={r.cogs_missing_lines > 0 ? 'Some items sold have no cost' : 'Includes estimated costs'}>est.</span>}</td>
                    <td>{formatPeso(r.operating_expenses)}</td>
                    <td className={r.operating_profit === null ? 'text-sepia' : r.operating_profit >= 0 ? 'text-leaf' : 'text-alert'}>{r.operating_profit === null ? (r.net_sales ? ND : '–') : formatPeso(r.operating_profit)}</td>
                    <td>{pct(margin(r.operating_profit, r.net_sales))}</td>
                    <td>{formatPeso(r.cash_in)}</td>
                    <td>{formatPeso(r.cash_out)}</td>
                    <td className={r.cash_in - r.cash_out >= 0 ? '' : 'text-alert'}>{formatPeso(r.cash_in - r.cash_out)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-sepia">“Not enough data” means there were sales but Loyverse had no item costs, so profit can’t be worked out. “–” means no sales.</p>
        </section>
      )}

      <TargetCard />
    </div>
  )
}
