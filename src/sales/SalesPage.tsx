import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowLeft, Info, PlugZap, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso } from '../lib/format'
import { syncUntilDone } from '../lib/loyverse'
import { useDataChanged } from '../lib/events'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/States'
import { PRESETS, autoGrain, compareRange, fmtRange, periodLabel, presetRange, type Compare, type Grain, type Preset, type Range } from './periods'
import ProductTable, { type ProductRow } from './ProductTable'
import Transactions from './Transactions'
import TargetCard from './TargetCard'

interface Summary {
  gross_sales: number; discounts: number; refunds: number; net_sales: number; taxes: number; tips: number
  transactions: number; refund_count: number; avg_transaction: number | null; cogs: number; lines_total: number; lines_without_cost: number
}
interface Point { period: string; net_sales: number; gross_sales: number; transactions: number }

const INK = '#2a1612', MUTED = '#7a5230', GRID = '#eadfcc', CURRENT = '#a8414a', COMPARE = '#c28a2e'
const num = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v]))
const axisPeso = (max: number) => (v: number) => (v === 0 ? '₱0' : max >= 10_000 ? `₱${+(v / 1000).toFixed(1)}K` : `₱${Math.round(v).toLocaleString('en-PH')}`)

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return ((data ?? []) as Record<string, unknown>[]).map(num) as T[]
}

function Delta({ now, before, invert = false }: { now: number; before: number | undefined; invert?: boolean }) {
  if (before === undefined) return null
  if (before === 0) return <span className="text-xs text-sepia">{now === 0 ? 'no change' : 'none before'}</span>
  const pct = ((now - before) / Math.abs(before)) * 100
  const good = invert ? pct < 0 : pct > 0
  const Icon = pct >= 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold ${Math.abs(pct) < 0.5 ? 'text-sepia' : good ? 'text-leaf' : 'text-alert'}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {pct >= 0 ? '+' : ''}{pct.toFixed(1)}%
    </span>
  )
}

function Kpi({ label, value, help, delta, tone = 'text-espresso' }: { label: string; value: string; help?: string; delta?: React.ReactNode; tone?: string }) {
  return (
    <div className="card min-w-0 p-4" title={help}>
      <div className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-sepia">{label}{help && <Info className="h-3 w-3 opacity-60" aria-label={help} />}</div>
      <div className={`mt-1 truncate font-display text-2xl ${tone}`}>{value}</div>
      <div className="h-4">{delta}</div>
    </div>
  )
}

function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string; payload: Record<string, unknown> }[]; label?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-latte bg-white px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <div className="mb-1 font-bold text-espresso">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-espresso/80"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}{p.payload[`${p.name}_label`] ? ` (${p.payload[`${p.name}_label`]})` : ''}</span>
          <span className="font-bold tabular-nums text-espresso">{formatPeso(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

export default function SalesPage() {
  const { business, settings } = useBusiness()
  const saved = settings.characters?.sales as (Partial<Appearance> & { name?: string }) | undefined
  const name = saved?.name?.trim() || 'Bea'

  const [preset, setPreset] = useState<Preset>('this_month')
  const [custom, setCustom] = useState<Range>(() => presetRange('this_month', { from: '', to: '' }))
  const [compare, setCompare] = useState<Compare>('previous')
  const [customCmp, setCustomCmp] = useState<Range>(() => presetRange('last_month', { from: '', to: '' }))
  const [grainChoice, setGrainChoice] = useState<Grain | 'auto'>('auto')

  const range = presetRange(preset, custom)
  const cmp = compareRange(range, compare, customCmp, preset)
  const grain: Grain = grainChoice === 'auto' ? autoGrain(range) : grainChoice

  const [conn, setConn] = useState<{ status: string; last_successful_sync_at: string | null } | null>(null)
  const [hasData, setHasData] = useState<boolean | null>(null)
  const [data, setData] = useState<{ s: Summary; c?: Summary; series: Point[]; cseries: Point[]; cats: { category_name: string; net_sales: number; qty_sold: number }[]; pays: { payment_name: string; amount: number; payments: number }[]; hours: { hour: number; net_sales: number; transactions: number }[]; products: ProductRow[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const [c, any] = await Promise.all([
        supabase.from('loyverse_connections').select('status, last_successful_sync_at').eq('business_id', business.id).maybeSingle(),
        supabase.from('sales_receipts').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
      ])
      if (c.error) throw c.error
      setConn(c.data)
      setHasData((any.count ?? 0) > 0)
      if (!(any.count ?? 0)) { setData(null); return }
      const args = { p_business: business.id, p_from: range.from, p_to: range.to }
      const cargs = cmp && { p_business: business.id, p_from: cmp.from, p_to: cmp.to }
      const [s, series, cats, pays, hours, products, cs, cseries] = await Promise.all([
        rpc<Summary>('sales_summary', args),
        rpc<Point>('sales_timeseries', { ...args, p_grain: grain }),
        rpc<{ category_name: string; net_sales: number; qty_sold: number }>('sales_by_category', args),
        rpc<{ payment_name: string; amount: number; payments: number }>('sales_by_payment', args),
        rpc<{ hour: number; net_sales: number; transactions: number }>('sales_by_hour', args),
        rpc<ProductRow>('sales_by_product', args),
        cargs ? rpc<Summary>('sales_summary', cargs) : Promise.resolve([] as Summary[]),
        cargs ? rpc<Point>('sales_timeseries', { ...cargs, p_grain: grain }) : Promise.resolve([] as Point[]),
      ])
      setData({ s: s[0], c: cs[0], series, cseries, cats, pays, hours, products })
    } catch (err) {
      const m = errorMessage(err)
      setError(/sales_summary|schema cache/.test(m) ? 'The sales report functions aren’t installed yet. Run 0012_sales_engine.sql in Supabase.' : m)
    }
  }, [business.id, range.from, range.to, cmp?.from, cmp?.to, grain]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setData(null); load() }, [load])
  useDataChanged(load)

  async function syncNow() {
    setSyncing('Syncing…')
    try {
      await syncUntilDone((p) => setSyncing(`Syncing… ${p.fetched.toLocaleString()} receipts checked`))
      setSyncing(null)
    } catch (err) {
      setSyncing(null)
      setError(errorMessage(err))
    }
  }

  const trend = useMemo(() => {
    if (!data) return []
    return data.series.map((p, i) => ({
      label: periodLabel(p.period, grain),
      'This period': p.net_sales,
      ...(cmp && data.cseries[i] ? { 'Compared period': data.cseries[i].net_sales, 'Compared period_label': periodLabel(data.cseries[i].period, grain) } : {}),
    }))
  }, [data, grain, cmp])
  const trendMax = Math.max(0, ...trend.flatMap((t) => [Number(t['This period']) || 0, Number((t as Record<string, unknown>)['Compared period']) || 0]))

  const s = data?.s
  const c = data?.c
  const cogsKnown = s && s.lines_total > 0 && s.lines_without_cost < s.lines_total
  const lastSync = conn?.last_successful_sync_at ? new Date(conn.last_successful_sync_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>
      <header className="flex flex-wrap items-center gap-4">
        <div className="flex h-20 w-16 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-cream to-latte shadow-[var(--shadow-card)]">
          <AvatarBadge look={resolveAppearance('sales', saved)} accessory={ROLE_ACCESSORY.sales} size={50} animated />
        </div>
        <div className="flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-sepia">{name} · Sales Manager</p>
          <h1 className="font-display text-3xl text-espresso">Sales</h1>
          <p className="text-sm text-sepia">Real receipts from Loyverse{lastSync ? ` · last synced ${lastSync}` : ''}.</p>
        </div>
        {conn?.status === 'connected' && (
          <button className="btn-ghost border border-latte" onClick={syncNow} disabled={Boolean(syncing)}>
            {syncing ? <Spinner className="!h-4 !w-4" /> : <RefreshCw className="h-4 w-4" />} {syncing ?? 'Sync now'}
          </button>
        )}
      </header>

      {error && <ErrorState message={error} onRetry={load} />}
      {hasData === null && !error && <LoadingState label="Counting the till…" />}

      {hasData === false && (
        <div className="card flex flex-col items-center gap-3 p-8 text-center">
          <PlugZap className="h-10 w-10 text-caramel" />
          <h2 className="font-display text-2xl text-maroon">{conn?.status === 'connected' ? 'No sales imported yet' : 'Loyverse is not connected'}</h2>
          <p className="max-w-lg text-sm text-sepia">
            {conn?.status === 'connected'
              ? 'The connection works, but no receipts have been imported for your chosen start date yet. Click Sync now, or check the start date in Settings.'
              : `${name} only shows real sales from your Loyverse POS. Nothing here is made up. Connect Loyverse once in Settings and your receipts will import automatically.`}
          </p>
          {conn?.status !== 'connected' && <Link to="/settings" className="btn-primary"><PlugZap className="h-4 w-4" /> Connect Loyverse in Settings</Link>}
        </div>
      )}

      {hasData && (
        <>
          {/* filters: one row above everything */}
          <div className="card flex flex-wrap items-end gap-3 p-4">
            <div>
              <label className="label" htmlFor="s-period">Period</label>
              <select id="s-period" className="input !w-auto" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
                {PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            {preset === 'custom' && (
              <>
                <div><label className="label" htmlFor="s-from">From</label><input id="s-from" type="date" className="input !w-auto" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></div>
                <div><label className="label" htmlFor="s-to">To</label><input id="s-to" type="date" className="input !w-auto" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></div>
              </>
            )}
            <div>
              <label className="label" htmlFor="s-cmp">Compare with</label>
              <select id="s-cmp" className="input !w-auto" value={compare} onChange={(e) => setCompare(e.target.value as Compare)}>
                <option value="previous">{preset === 'this_month' ? 'Same days last month' : preset === 'this_year' ? 'Same dates last year' : preset === 'this_week' ? 'Last week' : preset === 'last_month' ? 'The month before' : 'Previous period'}</option>
                <option value="last_year">Same dates last year</option>
                <option value="custom">Other dates…</option>
                <option value="none">No comparison</option>
              </select>
            </div>
            {compare === 'custom' && (
              <>
                <div><label className="label" htmlFor="c-from">From</label><input id="c-from" type="date" className="input !w-auto" value={customCmp.from} onChange={(e) => setCustomCmp({ ...customCmp, from: e.target.value })} /></div>
                <div><label className="label" htmlFor="c-to">To</label><input id="c-to" type="date" className="input !w-auto" value={customCmp.to} onChange={(e) => setCustomCmp({ ...customCmp, to: e.target.value })} /></div>
              </>
            )}
            <div>
              <div className="label">Chart by</div>
              <div className="flex rounded-xl border border-latte bg-white p-0.5">
                {(['auto', 'day', 'week', 'month', 'year'] as const).map((g) => (
                  <button key={g} onClick={() => setGrainChoice(g)} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold capitalize ${grainChoice === g ? 'bg-maroon text-cream' : 'text-roast'}`}>{g}</button>
                ))}
              </div>
            </div>
            <p className="w-full text-xs text-sepia">Showing <b>{fmtRange(range)}</b>{cmp ? <> compared with <b>{fmtRange(cmp)}</b></> : null}. All dates are Manila time.</p>
          </div>

          {!data && !error && <LoadingState label="Crunching the numbers…" />}
          {data && s && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi label="Net sales" value={formatPeso(s.net_sales)} help="Gross sales − discounts − refunds" delta={<Delta now={s.net_sales} before={c?.net_sales} />} tone="text-maroon" />
                <Kpi label="Gross sales" value={formatPeso(s.gross_sales)} help="Sales before discounts and refunds" delta={<Delta now={s.gross_sales} before={c?.gross_sales} />} />
                <Kpi label="Transactions" value={s.transactions.toLocaleString('en-PH')} help="Completed sale receipts (cancelled receipts excluded)" delta={<Delta now={s.transactions} before={c?.transactions} />} />
                <Kpi label="Avg. transaction" value={s.avg_transaction === null ? 'Not enough data' : formatPeso(s.avg_transaction)} help="Net sales ÷ transactions" delta={s.avg_transaction !== null && c?.avg_transaction ? <Delta now={s.avg_transaction} before={c.avg_transaction} /> : null} />
                <Kpi label="Discounts" value={formatPeso(s.discounts)} delta={<Delta now={s.discounts} before={c?.discounts} invert />} />
                <Kpi label="Refunds" value={formatPeso(s.refunds)} help={`${s.refund_count} refund receipt${s.refund_count === 1 ? '' : 's'}`} delta={<Delta now={s.refunds} before={c?.refunds} invert />} />
                <Kpi label="Taxes collected" value={formatPeso(s.taxes)} help="Shown separately. If your prices include VAT, it is also inside gross and net sales." />
                <Kpi label="Tips" value={formatPeso(s.tips)} help="Tips belong to staff. Not counted as café revenue." />
              </div>

              <TargetCard />

              <section className="card p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-lg text-maroon">Net sales trend</h3>
                  <span className="text-xs text-sepia">by {grain}</span>
                </div>
                <div className="mt-2 h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ left: 0, right: 16, top: 8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={16} />
                      <YAxis tickFormatter={axisPeso(trendMax)} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={58} />
                      <Tooltip content={<Tip />} />
                      {cmp && <Legend verticalAlign="top" align="right" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12 }} formatter={(v: string) => <span style={{ color: INK }}>{v}</span>} />}
                      {cmp && <Line type="monotone" dataKey="Compared period" stroke={COMPARE} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />}
                      <Line type="monotone" dataKey="This period" stroke={CURRENT} strokeWidth={2} dot={trend.length <= 31 ? { r: 3, fill: CURRENT, stroke: '#fff', strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="grid gap-4 lg:grid-cols-3">
                <section className="card p-4">
                  <h3 className="font-display text-lg text-maroon">By category</h3>
                  {data.cats.length ? (
                    <div style={{ height: Math.max(120, data.cats.length * 32 + 20) }} className="mt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.cats.map((x) => ({ name: x.category_name, 'Net sales': x.net_sales }))} layout="vertical" margin={{ left: 0, right: 64, top: 0, bottom: 0 }}>
                          <XAxis type="number" hide />
                          <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                          <Tooltip content={<Tip />} cursor={{ fill: '#f6ecdc' }} />
                          <Bar dataKey="Net sales" fill={CURRENT} barSize={16} radius={[0, 4, 4, 0]}>
                            <LabelList dataKey="Net sales" position="right" formatter={(v: unknown) => `₱${Math.round(Number(v)).toLocaleString('en-PH')}`} style={{ fontSize: 11, fill: INK, fontWeight: 700 }} />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <p className="mt-2 text-sm text-sepia">No sales in this period.</p>}
                </section>
                <section className="card p-4">
                  <h3 className="font-display text-lg text-maroon">By payment method</h3>
                  {data.pays.length ? (
                    <ul className="mt-3 space-y-2">
                      {data.pays.map((p) => {
                        const total = data.pays.reduce((a, b) => a + Math.max(0, b.amount), 0) || 1
                        return (
                          <li key={p.payment_name}>
                            <div className="flex justify-between text-sm"><span>{p.payment_name}</span><span className="font-bold tabular-nums">{formatPeso(p.amount)}</span></div>
                            <div className="mt-1 h-2 rounded-full bg-latte/60"><div className="h-full rounded-full" style={{ width: `${Math.max(0, (p.amount / total) * 100)}%`, background: CURRENT }} /></div>
                            <div className="text-[11px] text-sepia">{p.payments} payment{p.payments === 1 ? '' : 's'} · {((p.amount / total) * 100).toFixed(0)}%</div>
                          </li>
                        )
                      })}
                    </ul>
                  ) : <p className="mt-2 text-sm text-sepia">No payments in this period.</p>}
                </section>
                <section className="card p-4">
                  <h3 className="font-display text-lg text-maroon">Busiest hours</h3>
                  <div className="mt-2 h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.hours.filter((h) => h.hour >= 6 && h.hour <= 23).map((h) => ({ name: `${h.hour % 12 || 12}${h.hour < 12 ? 'a' : 'p'}`, 'Net sales': h.net_sales }))} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke={GRID} />
                        <XAxis dataKey="name" tick={{ fontSize: 10, fill: MUTED }} axisLine={{ stroke: GRID }} tickLine={false} interval={1} />
                        <YAxis hide />
                        <Tooltip content={<Tip />} cursor={{ fill: '#f6ecdc' }} />
                        <Bar dataKey="Net sales" fill={CURRENT} barSize={12} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="text-[11px] text-sepia">6 AM to 11 PM, Manila time</p>
                </section>
              </div>

              {!cogsKnown && s.transactions > 0 && (
                <p className="flex items-start gap-2 rounded-xl bg-amber/15 p-3 text-sm text-roast">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" /> Item costs aren’t set in Loyverse for most products, so cost of goods and gross profit show as “Not enough data”. Add a cost to each item in Loyverse Back Office → Items to unlock them.
                </p>
              )}

              {data.products.length ? <ProductTable rows={data.products} range={range} netTotal={s.net_sales} /> : <EmptyState title="No products sold in this period" />}
              <Transactions range={range} />
            </>
          )}
        </>
      )}
    </div>
  )
}
