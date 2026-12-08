import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronLeft, ChevronRight, Download, Table2 } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { formatPeso } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import {
  PL_CLASS, currentMonth, explainError, fetchExpenses, formatDate, monthLabel, monthRange, paymentMethodLabel, shiftMonth,
  type Expense, type PlClass,
} from './data'

const CLASSES: PlClass[] = ['operating', 'cogs_purchase', 'capital']
const INK = '#2a1612'
const MUTED = '#7a5230'
const GRID = '#eadfcc'

/** One tick style per axis: all compact (₱25K) if the axis reaches 10,000, otherwise in full (₱2,500). */
const axisFormatter = (max: number) => (v: number) =>
  v === 0 ? '₱0' : max >= 1_000_000 ? `₱${+(v / 1_000_000).toFixed(1)}M` : max >= 10_000 ? `₱${+(v / 1000).toFixed(1)}K` : `₱${Math.round(v).toLocaleString('en-PH')}`
const fullPeso = (v: number) => `₱${Math.round(v).toLocaleString('en-PH')}`

/** Stacked column segment: square everywhere except the top end of the stack, which gets 4px rounding. */
function StackSegment(props: { x?: number; y?: number; width?: number; height?: number; fill?: string; dataKey?: string; payload?: Record<string, number> }) {
  const { x = 0, y = 0, width = 0, height = 0, fill, dataKey, payload } = props
  if (height <= 0) return null
  const order = CLASSES.map((c) => PL_CLASS[c].short)
  const top = [...order].reverse().find((k) => (payload?.[k] ?? 0) > 0)
  const r = dataKey === top ? Math.min(4, height, width / 2) : 0
  const h = Math.max(0, height - 2) // 2px surface gap between segments
  const yy = y + 2
  if (!r) return <rect x={x} y={yy} width={width} height={h} fill={fill} />
  return <path d={`M${x},${yy + h} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + width - r} Q${x + width},${yy} ${x + width},${yy + r} V${yy + h} Z`} fill={fill} />
}

function Tile({ label, value, sub, dot }: { label: string; value: string; sub?: string; dot?: string }) {
  return (
    <div className="card min-w-[150px] flex-1 p-4">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-sepia">
        {dot && <span className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />}
        {label}
      </div>
      <div className="mt-1 font-display text-2xl text-espresso">{value}</div>
      {sub && <div className="text-xs text-sepia">{sub}</div>}
    </div>
  )
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null
  const total = payload.reduce((s, p) => s + (p.value || 0), 0)
  return (
    <div className="rounded-xl border border-latte bg-white px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <div className="mb-1 font-bold text-espresso">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-espresso/80"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
          <span className="font-bold tabular-nums text-espresso">{formatPeso(p.value)}</span>
        </div>
      ))}
      {payload.length > 1 && <div className="mt-1 flex justify-between border-t border-latte pt-1 font-bold text-espresso"><span>Total</span><span>{formatPeso(total)}</span></div>}
    </div>
  )
}

export default function MonthlyReport({ refreshKey }: { refreshKey: number }) {
  const { business } = useBusiness()
  const [ym, setYm] = useState(currentMonth())
  const [rows, setRows] = useState<Expense[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showTables, setShowTables] = useState(false)

  const first = shiftMonth(ym, -11)
  const load = useCallback(async () => {
    setError(null)
    setRows(null)
    try {
      setRows(await fetchExpenses(business.id, monthRange(first).from, monthRange(ym).to, 20000))
    } catch (err) {
      setError(explainError(err))
    }
  }, [business.id, first, ym])
  useEffect(() => { load() }, [load, refreshKey])

  const r = useMemo(() => {
    if (!rows) return null
    const { from, to } = monthRange(ym)
    const prev = monthRange(shiftMonth(ym, -1))
    const month = rows.filter((e) => e.transaction_date >= from && e.transaction_date <= to)
    const prevTotal = rows.filter((e) => e.transaction_date >= prev.from && e.transaction_date <= prev.to).reduce((s, e) => s + e.amount, 0)
    const sum = (list: Expense[]) => list.reduce((s, e) => s + e.amount, 0)
    const byClass = Object.fromEntries(CLASSES.map((c) => [c, sum(month.filter((e) => e.expense_categories?.pl_class === c))])) as Record<PlClass, number>

    const catMap = new Map<string, { name: string; cls: PlClass; amount: number; count: number }>()
    for (const e of month) {
      const key = e.category_id
      const cur = catMap.get(key) ?? { name: e.expense_categories?.name ?? 'Unknown', cls: e.expense_categories?.pl_class ?? 'operating', amount: 0, count: 0 }
      cur.amount += e.amount; cur.count++
      catMap.set(key, cur)
    }
    const byCategory = [...catMap.values()].sort((a, b) => b.amount - a.amount)

    const methodMap = new Map<string, number>()
    for (const e of month) methodMap.set(e.payment_method, (methodMap.get(e.payment_method) ?? 0) + e.amount)
    const byMethod = [...methodMap.entries()].map(([m, a]) => ({ m, a })).sort((a, b) => b.a - a.a)

    const vendorMap = new Map<string, number>()
    for (const e of month) {
      const v = e.suppliers?.name ?? e.vendor_name
      if (v) vendorMap.set(v, (vendorMap.get(v) ?? 0) + e.amount)
    }
    const topVendors = [...vendorMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)

    const trend = Array.from({ length: 12 }, (_, i) => {
      const m = shiftMonth(first, i)
      const mr = monthRange(m)
      const list = rows.filter((e) => e.transaction_date >= mr.from && e.transaction_date <= mr.to)
      const row: Record<string, number | string> = { month: monthLabel(m, 'short').replace(' 20', " '") }
      for (const c of CLASSES) row[PL_CLASS[c].short] = Math.round(sum(list.filter((e) => e.expense_categories?.pl_class === c)) * 100) / 100
      return row
    })

    const total = sum(month)
    const paid = sum(month.filter((e) => e.payment_status === 'paid'))
    const unpaidList = month.filter((e) => e.payment_status === 'unpaid').sort((a, b) => a.transaction_date.localeCompare(b.transaction_date))
    return { month, total, paid, unpaid: total - paid, unpaidList, prevTotal, byClass, byCategory, byMethod, topVendors, trend }
  }, [rows, ym, first])

  function exportReport() {
    if (!r) return
    const rowsOut: (string | number)[][] = r.byCategory.map((c) => [c.name, PL_CLASS[c.cls].short, c.count, c.amount.toFixed(2), r.total ? ((c.amount / r.total) * 100).toFixed(1) + '%' : ''])
    rowsOut.push(['TOTAL', '', r.month.length, r.total.toFixed(2), '100%'])
    rowsOut.push([])
    for (const c of CLASSES) rowsOut.push([PL_CLASS[c].label, '', '', r.byClass[c].toFixed(2), ''])
    rowsOut.push(['Paid', '', '', r.paid.toFixed(2), ''], ['Unpaid', '', '', r.unpaid.toFixed(2), ''])
    downloadCsv(`HWYL expense report ${ym}.csv`, toCsv(['Category', 'Type', 'Count', 'Amount (PHP)', 'Share'], rowsOut))
  }

  const change = r && r.prevTotal > 0 ? ((r.total - r.prevTotal) / r.prevTotal) * 100 : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button className="btn-ghost !px-2" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Previous month"><ChevronLeft className="h-5 w-5" /></button>
          <input type="month" className="input !w-auto font-bold" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Month" />
          <button className="btn-ghost !px-2" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Next month"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost border border-latte" onClick={() => setShowTables((v) => !v)}><Table2 className="h-4 w-4" /> {showTables ? 'Hide' : 'Show'} data tables</button>
          <button className="btn-ghost border border-latte" onClick={exportReport} disabled={!r?.month.length}><Download className="h-4 w-4" /> Download report</button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !r && <LoadingState label="Building the report…" />}

      {r && (
        <>
          <div className="flex flex-wrap gap-3">
            <Tile label={`Total · ${monthLabel(ym)}`} value={formatPeso(r.total)}
              sub={change === null ? (r.prevTotal === 0 ? 'Nothing recorded last month to compare' : '') : `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(0)}% vs ${monthLabel(shiftMonth(ym, -1), 'short')}`} />
            <Tile label="Paid" value={formatPeso(r.paid)} sub="Money already out" />
            <Tile label="Unpaid" value={formatPeso(r.unpaid)} sub={`${r.unpaidList.length} bill${r.unpaidList.length === 1 ? '' : 's'} still to pay`} />
          </div>
          <div className="flex flex-wrap gap-3">
            {CLASSES.map((c) => (
              <Tile key={c} dot={PL_CLASS[c].color} label={PL_CLASS[c].label} value={formatPeso(r.byClass[c])}
                sub={r.total ? `${((r.byClass[c] / r.total) * 100).toFixed(0)}% of the month` : PL_CLASS[c].help.split('.')[0]} />
            ))}
          </div>
          <p className="px-1 text-xs text-sepia">
            Why three types? Only <b>operating expenses</b> are subtracted again in the profit report. Stock purchases become cost of goods when items sell,
            and equipment is a one-off asset, so counting them as monthly expenses would double-count. Ramon (General Manager) uses this split.
          </p>

          {r.month.length === 0 ? (
            <EmptyState title={`No expenses recorded for ${monthLabel(ym)}`}>Add expenses in the Expenses tab, then come back for the report.</EmptyState>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">Where the money went</h3>
                <p className="text-xs text-sepia">By category, {monthLabel(ym)}</p>
                <div style={{ height: Math.max(160, r.byCategory.length * 34 + 30) }} className="mt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.byCategory.map((c) => ({ name: c.name, Amount: Math.round(c.amount * 100) / 100 }))} layout="vertical" margin={{ left: 4, right: 78, top: 4, bottom: 4 }}>
                      <CartesianGrid horizontal={false} stroke={GRID} />
                      <XAxis type="number" tickFormatter={axisFormatter(r.byCategory[0]?.amount ?? 0)} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f6ecdc' }} />
                      <Bar dataKey="Amount" fill="#a8414a" barSize={18} radius={[0, 4, 4, 0]}>
                        <LabelList dataKey="Amount" position="right" formatter={(v: unknown) => fullPeso(Number(v))} style={{ fontSize: 11, fill: INK, fontWeight: 700 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">Last 12 months</h3>
                <p className="text-xs text-sepia">Expenses by type, by month recorded</p>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-espresso/80">
                  {CLASSES.map((c) => <span key={c} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: PL_CLASS[c].color }} />{PL_CLASS[c].short}</span>)}
                </div>
                <div className="mt-2 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.trend} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis dataKey="month" tick={{ fontSize: 10, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} interval={0} angle={-35} textAnchor="end" height={44} />
                      <YAxis tickFormatter={axisFormatter(Math.max(0, ...r.trend.map((t) => CLASSES.reduce((s, c) => s + Number(t[PL_CLASS[c].short]), 0))))} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={52} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f6ecdc' }} />
                      {CLASSES.map((c) => (
                        <Bar key={c} dataKey={PL_CLASS[c].short} stackId="t" fill={PL_CLASS[c].color} barSize={22} shape={<StackSegment />} />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">How it was paid</h3>
                <ul className="mt-2 divide-y divide-latte text-sm">
                  {r.byMethod.map(({ m, a }) => (
                    <li key={m} className="flex justify-between py-1.5"><span>{paymentMethodLabel(m)}</span><span className="font-bold tabular-nums">{formatPeso(a)}</span></li>
                  ))}
                </ul>
                <h3 className="mt-4 font-display text-lg text-maroon">Top vendors</h3>
                {r.topVendors.length ? (
                  <ul className="mt-2 divide-y divide-latte text-sm">
                    {r.topVendors.map(([v, a]) => <li key={v} className="flex justify-between py-1.5"><span className="truncate pr-2">{v}</span><span className="font-bold tabular-nums">{formatPeso(a)}</span></li>)}
                  </ul>
                ) : <p className="mt-1 text-sm text-sepia">No vendors recorded on this month’s expenses.</p>}
              </section>

              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">Still to pay</h3>
                {r.unpaidList.length ? (
                  <ul className="mt-2 divide-y divide-latte text-sm">
                    {r.unpaidList.map((e) => (
                      <li key={e.id} className="flex justify-between gap-3 py-1.5">
                        <span className="min-w-0"><span className="block truncate font-bold">{e.name}</span><span className="text-xs text-sepia">{formatDate(e.transaction_date)} · {e.suppliers?.name ?? e.vendor_name ?? 'No vendor'}</span></span>
                        <span className="font-bold tabular-nums text-caramel">{formatPeso(e.amount)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-sm text-leaf">Everything recorded for this month is paid. 🎉</p>}
              </section>
            </div>
          )}

          {showTables && (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="card overflow-x-auto p-4">
                <h3 className="font-display text-lg text-maroon">By category · {monthLabel(ym)}</h3>
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase tracking-wide text-sepia"><th className="py-1">Category</th><th>Type</th><th className="text-right">Count</th><th className="text-right">Amount</th><th className="text-right">Share</th></tr></thead>
                  <tbody className="divide-y divide-latte">
                    {r.byCategory.map((c) => (
                      <tr key={c.name}><td className="py-1.5">{c.name}</td><td>{PL_CLASS[c.cls].short}</td><td className="text-right">{c.count}</td><td className="text-right tabular-nums">{formatPeso(c.amount)}</td><td className="text-right">{r.total ? ((c.amount / r.total) * 100).toFixed(1) : 0}%</td></tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section className="card overflow-x-auto p-4">
                <h3 className="font-display text-lg text-maroon">Last 12 months</h3>
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase tracking-wide text-sepia"><th className="py-1">Month</th>{CLASSES.map((c) => <th key={c} className="text-right">{PL_CLASS[c].short}</th>)}<th className="text-right">Total</th></tr></thead>
                  <tbody className="divide-y divide-latte">
                    {r.trend.map((t) => {
                      const tot = CLASSES.reduce((s, c) => s + Number(t[PL_CLASS[c].short]), 0)
                      return <tr key={String(t.month)}><td className="py-1.5">{t.month}</td>{CLASSES.map((c) => <td key={c} className="text-right tabular-nums">{formatPeso(Number(t[PL_CLASS[c].short]))}</td>)}<td className="text-right font-bold tabular-nums">{formatPeso(tot)}</td></tr>
                    })}
                  </tbody>
                </table>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
