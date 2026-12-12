import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BarChart3, Boxes, Download, FileText, HeartPulse, Printer, Wallet } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { useDataChanged } from '../lib/events'
import PeriodPicker, { usePeriod } from '../components/PeriodPicker'
import { ErrorState, LoadingState } from '../components/States'
import { fmtRange } from '../sales/periods'
import CostEstimates from './CostEstimates'
import { REPORTS, type Cell, type Column, type ReportDef, type ReportData, type ReportGroup, type Table } from './definitions'

const GROUP_ICON: Record<ReportGroup, typeof FileText> = { Sales: BarChart3, Money: Wallet, Stock: Boxes, Personal: HeartPulse }
const ROW_LIMIT = 300

function fmt(v: Cell, c: Pick<Column, 'kind' | 'empty'>): string {
  if (v === null || v === undefined || v === '') return c.empty ?? '–'
  if (typeof v === 'string' && c.kind !== 'date') return v
  switch (c.kind) {
    case 'peso': return formatPeso(Number(v))
    case 'pct': return `${Number(v).toFixed(1)}%`
    case 'num': return Number(v).toLocaleString('en-PH', { maximumFractionDigits: 3 })
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : String(v)
    default: return String(v)
  }
}
/** CSV keeps raw numbers; "Not enough data" is written out so a blank is never mistaken for zero. */
const csvCell = (v: Cell, c: Column) => (v === null || v === undefined ? (c.empty && /not enough/i.test(c.empty) ? c.empty : '') : v)
const tableCsv = (t: Table) => toCsv(t.columns.map((c) => c.label || 'Item'), [...t.rows, ...(t.totals ? [t.totals] : [])].map((r) => r.map((v, i) => csvCell(v, t.columns[i]))))

function ReportTable({ t }: { t: Table }) {
  const [all, setAll] = useState(false)
  const rows = all ? t.rows : t.rows.slice(0, ROW_LIMIT)
  const right = (c: Column) => c.kind !== 'text' && c.kind !== 'date'
  return (
    <section className="card overflow-hidden p-0 print:break-inside-auto">
      <div className="flex items-center justify-between gap-2 border-b border-latte px-4 py-2.5">
        <h3 className="font-display text-lg text-maroon">{t.title} <span className="font-sans text-xs text-sepia">({t.rows.length} row{t.rows.length === 1 ? '' : 's'})</span></h3>
        <button className="btn-ghost !py-1 text-xs print:hidden" disabled={!t.rows.length} onClick={() => downloadCsv(t.csvName, tableCsv(t))}><Download className="h-3.5 w-3.5" /> CSV</button>
      </div>
      {t.rows.length === 0 ? <p className="p-4 text-sm text-sepia">Nothing recorded for these dates.</p> : (
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full text-sm print:text-[9pt]">
            <thead>
              <tr className="border-b border-latte bg-cream/50 text-xs uppercase tracking-wide text-sepia">
                {t.columns.map((c, i) => <th key={i} className={`whitespace-nowrap px-3 py-2 font-bold ${right(c) ? 'text-right' : 'text-left'}`}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-latte/60">
                  {r.map((v, i) => {
                    const c = t.columns[i]
                    const empty = v === null || v === undefined
                    return <td key={i} className={`px-3 py-1.5 ${right(c) ? 'whitespace-nowrap text-right tabular-nums' : ''} ${i === 0 ? 'font-bold text-espresso' : ''} ${empty ? 'text-sepia' : typeof v === 'number' && v < 0 && c.kind === 'peso' ? 'text-alert' : ''}`}>{fmt(v, c)}</td>
                  })}
                </tr>
              ))}
            </tbody>
            {t.totals && (
              <tfoot>
                <tr className="bg-cream/70 font-bold">
                  {t.totals.map((v, i) => <td key={i} className={`px-3 py-2 ${right(t.columns[i]) ? 'text-right tabular-nums' : ''}`}>{v === '' ? '' : fmt(v, t.columns[i])}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
          {t.rows.length > ROW_LIMIT && !all && (
            <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-sepia print:hidden">
              <span>Showing the first {ROW_LIMIT} of {t.rows.length}. The CSV always has every row.</span>
              <button className="btn-ghost !py-1 text-xs" onClick={() => setAll(true)}>Show all (also for printing)</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function ReportView({ def }: { def: ReportDef }) {
  const { business } = useBusiness()
  const { user } = useAuth()
  const today = manilaToday()
  const period = usePeriod(def.preset, def.compare ? 'previous' : 'none', def.customStart?.(today))
  const { range, cmp } = period
  const valid = range.from && range.to && range.from <= range.to
  const [data, setData] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const generated = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })

  const load = useCallback(async () => {
    if (!valid || !user) return
    try {
      const d = await def.load({ businessId: business.id, userId: user.id, range, cmp: def.compare ? cmp : null })
      setError(null); setData(d)
    } catch (e) { setError(errorMessage(e)) }
  }, [def, business.id, user, range.from, range.to, cmp?.from, cmp?.to, valid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); load() }, [load])
  useDataChanged(load)

  function downloadAll() {
    if (!data) return
    for (const t of data.tables) if (t.rows.length) downloadCsv(t.csvName, tableCsv(t))
  }

  return (
    <div className="space-y-4">
      {/* Shown on paper / PDF only */}
      <div className="hidden border-b-2 border-maroon pb-2 print:block">
        <div className="text-xs font-bold uppercase tracking-wide text-sepia">{business.name}</div>
        <h1 className="font-display text-2xl text-espresso">{def.title}</h1>
        <div className="text-sm text-roast">{def.period === 'none' ? `As of ${generated}` : `${fmtRange(range)}${def.compare && cmp ? ` · compared with ${fmtRange(cmp)}` : ''}`} · Generated {generated} (Manila time) · Amounts in ₱ PHP</div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h2 className="font-display text-2xl text-espresso">{def.title}</h2>
          <p className="text-sm text-sepia">{def.description}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost border border-latte" disabled={!data} onClick={downloadAll}><Download className="h-4 w-4" /> Download CSV{data && data.tables.length > 1 ? ` (${data.tables.filter((t) => t.rows.length).length} files)` : ''}</button>
          <button className="btn-primary" disabled={!data} onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / PDF</button>
        </div>
      </div>

      {def.period === 'range'
        ? <div className="print:hidden"><PeriodPicker {...period} showCompare={!!def.compare} /></div>
        : <p className="text-sm text-sepia print:hidden">This report shows where things stand today, so it has no date filter.</p>}

      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !data && <LoadingState label="Preparing the report…" />}
      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 print:grid-cols-5">
            {data.stats.map((s) => (
              <div key={s.label} className="card min-w-0 p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sepia">{s.label}</div>
                <div className={`break-words font-display text-xl leading-tight ${s.value === null ? 'text-sepia !text-base' : typeof s.value === 'number' && s.value < 0 ? 'text-alert' : 'text-espresso'}`} title={fmt(s.value, { kind: s.kind, empty: 'Not enough data' })}>
                  {fmt(s.value, { kind: s.kind, empty: 'Not enough data' })}
                </div>
                {s.note && <div className="text-[11px] text-sepia">{s.note}</div>}
              </div>
            ))}
          </div>
          {data.tables.map((t) => <ReportTable key={t.title} t={t} />)}
          {data.notes.length > 0 && (
            <ul className="space-y-1 rounded-xl bg-cream/60 p-4 text-xs text-roast print:bg-transparent print:p-0">
              {data.notes.map((x) => <li key={x}>• {x}</li>)}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

export default function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const def = REPORTS.find((r) => r.id === params.get('r')) ?? null
  const groups = (['Sales', 'Money', 'Stock', 'Personal'] as ReportGroup[]).map((g) => ({ g, list: REPORTS.filter((r) => r.group === g) }))

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8 print:max-w-none print:p-0">
      <div className="print:hidden">
        {def
          ? <button className="btn-ghost !px-2" onClick={() => setParams({}, { replace: false })}><ArrowLeft className="h-4 w-4" /> All reports</button>
          : <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>}
      </div>
      {!def && (
        <>
          <header>
            <p className="text-xs font-bold uppercase tracking-wide text-sepia">The café’s filing cabinet</p>
            <h1 className="font-display text-3xl text-espresso">Reports</h1>
            <p className="text-sm text-sepia">Pick a report, choose the dates, then download it as CSV (for Excel or Google Sheets) or print it / save it as a PDF.</p>
          </header>
          <CostEstimates />
          {groups.map(({ g, list }) => {
            const Icon = GROUP_ICON[g]
            return (
              <section key={g}>
                <h2 className="mb-2 flex items-center gap-2 font-display text-lg text-maroon"><Icon className="h-5 w-5" /> {g === 'Money' ? 'Money (profit, cash, expenses)' : g === 'Personal' ? 'Personal (only you can see these)' : g}</h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((r) => (
                    <button key={r.id} onClick={() => setParams({ r: r.id })} className="card group flex flex-col items-start justify-start p-4 text-left transition hover:-translate-y-0.5 hover:border-caramel">
                      <div className="flex items-center gap-2 font-bold text-espresso"><FileText className="h-4 w-4 text-caramel" />{r.title}</div>
                      <p className="mt-1 text-sm text-sepia">{r.description}</p>
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </>
      )}
      {def && <ReportView key={def.id} def={def} />}
    </div>
  )
}
