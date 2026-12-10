import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Download, RotateCcw, Settings2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { addDays } from '../sales/periods'
import { manilaTime } from '../lib/attendanceApi'
import { fmtDay } from './data'

/* ---------------- types ---------------- */
interface Settings { pay_period: 'weekly' | 'semi_monthly' | 'monthly' | null; week_start: number; tolerance_minutes: number | null; overtime_multiplier: number | null; unpaid_break_minutes: number | null; break_after_hours: number }
interface Line {
  employee_id: string; employee_name: string; work_date: string; attendance_id: string; clock_in: string; clock_out: string | null
  schedule_start: string | null; schedule_end: string | null; scheduled_minutes: number | null; worked_minutes: number | null; break_minutes: number
  base_minutes: number; overtime_minutes: number; undertime_minutes: number; pending_items: number; hourly_rate: number | null; overtime_multiplier: number | null
  amount: number | null; issues: string[]
}
interface Adj {
  id: string; employee_name: string; work_date: string; kind: string; effect: 'overtime' | 'undertime' | 'unscheduled'; minutes: number
  clock_in: string | null; clock_out: string | null; schedule_start: string | null; schedule_end: string | null; tolerance_minutes: number | null
  status: 'pending' | 'approved' | 'rejected' | 'superseded'; decider_name: string | null; decided_at: string | null; decision_reason: string | null; hourly_rate: number | null
}

const KIND: Record<string, string> = {
  early_clock_in: 'Clocked in early', late_clock_out: 'Clocked out late', late_clock_in: 'Clocked in late', early_clock_out: 'Clocked out early', unscheduled_shift: 'Worked without a scheduled shift',
}
const ISSUE: Record<string, string> = {
  missing_clock_out: 'no clock-out', no_rate: 'no pay rate', settings_missing: 'settings missing', pending_approval: 'waiting for approval', unscheduled: 'unscheduled shift not approved',
}
const hrs = (m: number | null | undefined) => (m === null || m === undefined ? '–' : `${(m / 60).toFixed(2)} h`)
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`)
const num = <T,>(o: Record<string, unknown>, keys: string[]) => { const r = { ...o }; for (const k of keys) if (r[k] !== null && r[k] !== undefined) r[k] = Number(r[k]); return r as T }

/* ---------------- pay periods ---------------- */
function periodFor(s: Settings | null, anchor: string): { from: string; to: string } {
  const d = new Date(anchor + 'T00:00:00Z')
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate()
  const iso = (dt: Date) => dt.toISOString().slice(0, 10)
  const monthEnd = iso(new Date(Date.UTC(y, m + 1, 0)))
  if (s?.pay_period === 'weekly') {
    const back = (d.getUTCDay() - s.week_start + 7) % 7
    const from = addDays(anchor, -back); return { from, to: addDays(from, 6) }
  }
  if (s?.pay_period === 'monthly') return { from: iso(new Date(Date.UTC(y, m, 1))), to: monthEnd }
  // semi-monthly (also the starting view before a period type is chosen)
  return day <= 15 ? { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(new Date(Date.UTC(y, m, 15))) } : { from: iso(new Date(Date.UTC(y, m, 16))), to: monthEnd }
}

/* ================= Payroll tab (Admin only) ================= */
export default function PayrollTab() {
  const { business } = useBusiness()
  const [settings, setSettings] = useState<Settings | null | undefined>(undefined)
  const [anchor, setAnchor] = useState(manilaToday())
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null)
  const [lines, setLines] = useState<Line[] | null>(null)
  const [adjs, setAdjs] = useState<Adj[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showSettings, setShowSettings] = useState(false)

  const loadSettings = useCallback(async () => {
    const { data, error } = await supabase.from('payroll_settings').select('*').eq('business_id', business.id).maybeSingle()
    if (error) { setError(/payroll_settings|schema cache/.test(error.message) ? 'Run 0017_cafe_manager_payroll.sql in Supabase to turn on payroll.' : errorMessage(error)); return }
    const s = data ? num<Settings>(data, ['tolerance_minutes', 'overtime_multiplier', 'unpaid_break_minutes', 'break_after_hours', 'week_start']) : null
    setSettings(s)
    if (!s || s.tolerance_minutes === null || s.overtime_multiplier === null || !s.pay_period) setShowSettings(true)
  }, [business.id])
  useEffect(() => { loadSettings() }, [loadSettings])

  const ready = !!settings && settings.tolerance_minutes !== null && settings.overtime_multiplier !== null && !!settings.pay_period
  const period = custom ?? periodFor(settings ?? null, anchor)

  const load = useCallback(async () => {
    if (!ready) return
    const [p, a] = await Promise.all([
      supabase.rpc('payroll_preview', { p_business: business.id, p_from: period.from, p_to: period.to }),
      supabase.rpc('payroll_adjustment_list', { p_business: business.id, p_from: period.from, p_to: period.to }),
    ])
    if (p.error || a.error) { setError(errorMessage(p.error ?? a.error)); return }
    setError(null)
    setLines(((p.data ?? []) as Record<string, unknown>[]).map((r) => num<Line>(r, ['scheduled_minutes', 'worked_minutes', 'break_minutes', 'base_minutes', 'overtime_minutes', 'undertime_minutes', 'pending_items', 'hourly_rate', 'overtime_multiplier', 'amount'])))
    setAdjs(((a.data ?? []) as Record<string, unknown>[]).map((r) => num<Adj>(r, ['minutes', 'tolerance_minutes', 'hourly_rate'])))
  }, [business.id, period.from, period.to, ready])
  useEffect(() => { setLines(null); load() }, [load])
  useDataChanged(load)

  const pending = adjs.filter((a) => a.status === 'pending')
  const decided = adjs.filter((a) => a.status === 'approved' || a.status === 'rejected')
  const issues = useMemo(() => {
    const c: Record<string, number> = {}
    for (const l of lines ?? []) for (const i of l.issues) c[i] = (c[i] ?? 0) + 1
    return c
  }, [lines])
  const incomplete = Object.keys(issues).length > 0

  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; days: Line[] }>()
    for (const l of lines ?? []) { const x = m.get(l.employee_id) ?? { id: l.employee_id, name: l.employee_name, days: [] }; x.days.push(l); m.set(l.employee_id, x) }
    return [...m.values()].map((p) => ({
      ...p,
      base: p.days.reduce((s, d) => s + d.base_minutes, 0), ot: p.days.reduce((s, d) => s + d.overtime_minutes, 0), ut: p.days.reduce((s, d) => s + d.undertime_minutes, 0),
      amount: p.days.every((d) => d.amount === null) ? null : Math.round(p.days.reduce((s, d) => s + (d.amount ?? 0), 0) * 100) / 100,
      missing: p.days.filter((d) => d.amount === null).length, flagged: p.days.filter((d) => d.issues.length).length,
      rates: [...new Set(p.days.map((d) => d.hourly_rate).filter((r): r is number => r !== null))],
    }))
  }, [lines])
  const total = people.reduce((s, p) => s + (p.amount ?? 0), 0)

  function exportCsv() {
    if (!lines) return
    downloadCsv(`hwyl-payroll-preview-${period.from}-to-${period.to}.csv`, toCsv(
      ['Staff', 'Date', 'Clock in', 'Clock out', 'Scheduled', 'Worked hours', 'Unpaid break (min)', 'Paid base hours', 'Approved overtime hours', 'Approved undertime hours', 'Hourly rate', 'Overtime multiplier', 'Amount', 'Status'],
      lines.map((l) => [l.employee_name, l.work_date, manilaTime(l.clock_in), manilaTime(l.clock_out), l.schedule_start ? `${manilaTime(l.schedule_start)}-${manilaTime(l.schedule_end)}` : 'none',
        l.worked_minutes === null ? '' : (l.worked_minutes / 60).toFixed(2), l.break_minutes, (l.base_minutes / 60).toFixed(2), (l.overtime_minutes / 60).toFixed(2), (l.undertime_minutes / 60).toFixed(2),
        l.hourly_rate ?? 'NO RATE', l.overtime_multiplier ?? '', l.amount ?? 'Not enough data', l.issues.length ? l.issues.map((i) => ISSUE[i] ?? i).join('; ') : 'ok']),
    ))
  }

  if (settings === undefined && !error) return <LoadingState />
  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-cream/80 p-3 text-sm text-roast">
        <b>Admin only.</b> A payroll <b>preview</b> from attendance. Nothing is paid automatically, and nothing is sent to a bank or payment app.
      </p>
      {error && <ErrorState message={error} onRetry={() => { loadSettings(); load() }} />}

      <SettingsCard settings={settings ?? null} open={showSettings} setOpen={setShowSettings} onSaved={() => { loadSettings(); emitDataChanged() }} />

      {ready && (
        <>
          <div className="card flex flex-wrap items-center gap-3 p-4">
            {!custom ? (
              <div className="flex min-w-0 flex-1 basis-64 items-center justify-between gap-1">
                <button className="btn-ghost shrink-0 !px-2" aria-label="Previous pay period" onClick={() => setAnchor(addDays(period.from, -1))}><ChevronLeft className="h-5 w-5" /></button>
                <div className="min-w-0 text-center">
                  <div className="text-xs font-bold uppercase tracking-wide text-sepia">Pay period</div>
                  <div className="font-display text-lg leading-tight text-espresso">{fmtDay(period.from, { month: 'short', day: 'numeric' })} – {fmtDay(period.to, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
                </div>
                <button className="btn-ghost shrink-0 !px-2" aria-label="Next pay period" onClick={() => setAnchor(addDays(period.to, 1))}><ChevronRight className="h-5 w-5" /></button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div><label className="label" htmlFor="pr-from">From</label><input id="pr-from" type="date" className="input" value={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} /></div>
                <div><label className="label" htmlFor="pr-to">To</label><input id="pr-to" type="date" className="input" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} /></div>
              </div>
            )}
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <button className="btn-ghost border border-latte text-sm" onClick={() => setCustom(custom ? null : period)}>{custom ? 'Back to pay periods' : 'Custom dates'}</button>
              <button className="btn-ghost border border-latte text-sm" disabled={!lines?.length} onClick={exportCsv}><Download className="h-4 w-4" /> CSV</button>
            </div>
          </div>

          {!lines && !error && <LoadingState label="Working out the hours…" />}
          {lines && (
            <>
              {incomplete ? (
                <div className="card border-amber/60 bg-amber/10 p-4 text-sm text-roast" role="status">
                  <div className="flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4 shrink-0" /> This payroll is incomplete</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-6">
                    {issues.pending_approval && <li>{pending.length} overtime/undertime item{pending.length === 1 ? '' : 's'} waiting for your decision (below).</li>}
                    {issues.unscheduled && <li>{issues.unscheduled === 1 ? '1 shift without a schedule isn’t' : `${issues.unscheduled} shifts without a schedule aren’t`} paid until you approve {issues.unscheduled === 1 ? 'it' : 'them'}.</li>}
                    {issues.no_rate && <li>{issues.no_rate} day{issues.no_rate === 1 ? '' : 's'} with no pay rate. Add a rate in Jun → Staff → person.</li>}
                    {issues.missing_clock_out && <li>{issues.missing_clock_out} day{issues.missing_clock_out === 1 ? '' : 's'} with no clock-out. Correct them in the Attendance tab.</li>}
                    {issues.settings_missing && <li>Payroll settings aren’t complete.</li>}
                  </ul>
                </div>
              ) : lines.length > 0 && (
                <p className="flex items-center gap-2 text-sm font-bold text-leaf" role="status"><Check className="h-4 w-4" /> Everything in this period is decided and has a rate.</p>
              )}

              <Approvals pending={pending} decided={decided} multiplier={settings?.overtime_multiplier ?? null} />

              {people.length === 0 ? (
                <EmptyState title="No attendance in this pay period">Clock-ins and clock-outs from the staff phones and the Today board appear here.</EmptyState>
              ) : (
                <section className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg text-maroon">Preview</h3>
                    <div className="text-sm text-roast">Total so far: <b className="font-display text-xl text-espresso">{formatPeso(total)}</b>{incomplete && <span className="text-xs text-sepia"> (incomplete)</span>}</div>
                  </div>
                  {people.map((p) => <PersonCard key={p.id} p={p} />)}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

/* ---------------- one person ---------------- */
function PersonCard({ p }: { p: { name: string; days: Line[]; base: number; ot: number; ut: number; amount: number | null; missing: number; flagged: number; rates: number[] } }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="card p-0">
      <button className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 p-4 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="min-w-0 flex-1 basis-40">
          <div className="break-words font-bold text-espresso">{p.name}</div>
          <div className="text-xs text-sepia">{p.days.length} day{p.days.length === 1 ? '' : 's'} · {p.rates.length ? p.rates.map((r) => `${formatPeso(r)}/h`).join(', ') : 'no rate'}{p.flagged ? ` · ${p.flagged} flagged` : ''}</div>
        </div>
        <div className="grid grid-cols-3 gap-3 text-right text-sm">
          <div><div className="text-[11px] uppercase text-sepia">Regular</div><div className="tabular-nums">{hrs(p.base - p.ut)}</div></div>
          <div><div className="text-[11px] uppercase text-sepia">Overtime</div><div className="tabular-nums">{hrs(p.ot)}</div></div>
          <div><div className="text-[11px] uppercase text-sepia">Amount</div><div className={`font-bold tabular-nums ${p.amount === null ? 'text-sepia' : 'text-espresso'}`}>{p.amount === null ? 'Not enough data' : formatPeso(p.amount)}</div></div>
        </div>
        <ChevronDown className={`h-4 w-4 shrink-0 text-sepia transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-latte">
          {/* phones: stacked; wider: table */}
          <ul className="divide-y divide-latte/60 md:hidden">
            {p.days.map((d) => (
              <li key={d.attendance_id} className="p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2"><b>{fmtDay(d.work_date)}</b><span className={`font-bold tabular-nums ${d.amount === null ? 'text-sepia' : ''}`}>{d.amount === null ? 'Not enough data' : formatPeso(d.amount)}</span></div>
                <div className="text-xs text-roast">Worked {manilaTime(d.clock_in)}–{d.clock_out ? manilaTime(d.clock_out) : '?'} · scheduled {d.schedule_start ? `${manilaTime(d.schedule_start)}–${manilaTime(d.schedule_end)}` : 'none'}</div>
                <div className="text-xs text-sepia">Paid {hrs(d.base_minutes - d.undertime_minutes)}{d.overtime_minutes ? ` + ${hrs(d.overtime_minutes)} OT` : ''}{d.break_minutes ? ` (after ${d.break_minutes} min unpaid break)` : ''}</div>
                {d.issues.length > 0 && <div className="mt-1 text-xs font-bold text-alert">{d.issues.map((i) => ISSUE[i] ?? i).join(' · ')}</div>}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-latte text-right text-xs uppercase text-sepia"><th className="p-2 text-left">Date</th><th className="p-2 text-left">Worked</th><th className="p-2 text-left">Scheduled</th><th className="p-2">Paid base</th><th className="p-2">OT ✓</th><th className="p-2">UT ✓</th><th className="p-2">Rate</th><th className="p-2">Amount</th><th className="p-2 text-left">Notes</th></tr></thead>
              <tbody>{p.days.map((d) => (
                <tr key={d.attendance_id} className="border-b border-latte/60 text-right tabular-nums">
                  <td className="whitespace-nowrap p-2 text-left font-bold">{fmtDay(d.work_date)}</td>
                  <td className="whitespace-nowrap p-2 text-left">{manilaTime(d.clock_in)}–{d.clock_out ? manilaTime(d.clock_out) : '?'}</td>
                  <td className="whitespace-nowrap p-2 text-left">{d.schedule_start ? `${manilaTime(d.schedule_start)}–${manilaTime(d.schedule_end)}` : <span className="text-sepia">none</span>}</td>
                  <td className="p-2">{hrs(d.base_minutes)}{d.break_minutes ? <div className="text-[10px] text-sepia">−{d.break_minutes} min break</div> : null}</td>
                  <td className="p-2">{d.overtime_minutes ? hrs(d.overtime_minutes) : '–'}</td>
                  <td className="p-2">{d.undertime_minutes ? `−${hrs(d.undertime_minutes)}` : '–'}</td>
                  <td className="p-2">{d.hourly_rate === null ? <span className="text-alert">none</span> : formatPeso(d.hourly_rate)}</td>
                  <td className={`p-2 font-bold ${d.amount === null ? 'text-sepia' : ''}`}>{d.amount === null ? 'Not enough data' : formatPeso(d.amount)}</td>
                  <td className="p-2 text-left text-xs text-alert">{d.issues.map((i) => ISSUE[i] ?? i).join(', ')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/* ---------------- approvals ---------------- */
function Approvals({ pending, decided, multiplier }: { pending: Adj[]; decided: Adj[]; multiplier: number | null }) {
  const [showDecided, setShowDecided] = useState(false)
  if (!pending.length && !decided.length) return null
  return (
    <section className="card p-4">
      <h3 className="font-display text-lg text-maroon">Overtime &amp; undertime approvals</h3>
      <p className="text-sm text-sepia">Differences bigger than your grace period. Nothing is added or deducted until you decide, and every decision needs a reason.</p>
      {pending.length === 0 ? <p className="mt-2 text-sm font-bold text-leaf">Nothing waiting.</p> : (
        <ul className="mt-3 space-y-2">{pending.map((a) => <AdjItem key={a.id} a={a} multiplier={multiplier} />)}</ul>
      )}
      {decided.length > 0 && (
        <>
          <button className="mt-3 text-sm font-bold text-sepia underline" onClick={() => setShowDecided(!showDecided)}>{showDecided ? 'Hide' : 'Show'} decided ({decided.length})</button>
          {showDecided && <ul className="mt-2 space-y-2">{decided.map((a) => <AdjItem key={a.id} a={a} multiplier={multiplier} />)}</ul>}
        </>
      )}
    </section>
  )
}

function AdjItem({ a, multiplier }: { a: Adj; multiplier: number | null }) {
  const [mode, setMode] = useState<'approve' | 'reject' | 'reopen' | null>(null)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const value = a.hourly_rate === null ? null : Math.round(a.hourly_rate * (a.minutes / 60) * (a.effect === 'overtime' ? (multiplier ?? 1) : 1) * 100) / 100
  async function submit() {
    if (!mode) return
    if (reason.trim().length < 3) { setErr('Please give a reason.'); return }
    setBusy(true); setErr(null)
    const { error } = await supabase.rpc('decide_payroll_adjustment', { p_id: a.id, p_decision: mode, p_reason: reason.trim() })
    setBusy(false)
    if (error) setErr(errorMessage(error)); else { setMode(null); setReason(''); emitDataChanged() }
  }
  const tone = a.status === 'approved' ? 'border-leaf/40 bg-leaf/5' : a.status === 'rejected' ? 'border-latte bg-cream/40' : 'border-amber/50 bg-white'
  return (
    <li className={`rounded-xl border p-3 text-sm ${tone}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 break-words font-bold text-espresso">{a.employee_name} · {fmtDay(a.work_date)}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${a.effect === 'overtime' ? 'bg-sage/25 text-leaf' : a.effect === 'undertime' ? 'bg-amber/25 text-roast' : 'bg-latte text-roast'}`}>{a.effect === 'unscheduled' ? 'Unscheduled' : a.effect}</span>
      </div>
      <div className="mt-1 text-roast"><b>{KIND[a.kind] ?? a.kind}</b>: {mins(a.minutes)}{value !== null && <> · {a.effect === 'undertime' ? 'deducts' : 'adds'} about <b>{formatPeso(value)}</b> if approved</>}</div>
      <div className="text-xs text-sepia">Worked {manilaTime(a.clock_in)}–{manilaTime(a.clock_out)}{a.schedule_start ? ` · scheduled ${manilaTime(a.schedule_start)}–${manilaTime(a.schedule_end)}` : ' · no schedule'} · grace {a.tolerance_minutes ?? '–'} min</div>
      {a.status !== 'pending' && (
        <div className="mt-1 break-words text-xs text-roast"><b>{a.status === 'approved' ? 'Approved' : 'Rejected'}</b> by {a.decider_name ?? 'Admin'} on {a.decided_at ? new Date(a.decided_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : ''}: “{a.decision_reason}”</div>
      )}
      {!mode ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {a.status === 'pending' ? (
            <>
              <button className="flex items-center gap-1 rounded-lg bg-leaf px-3 py-1 text-xs font-bold text-white" onClick={() => setMode('approve')}><Check className="h-3.5 w-3.5" /> Approve</button>
              <button className="flex items-center gap-1 rounded-lg border border-latte bg-white px-3 py-1 text-xs font-bold text-roast" onClick={() => setMode('reject')}><X className="h-3.5 w-3.5" /> Reject</button>
            </>
          ) : <button className="flex items-center gap-1 rounded-lg border border-latte bg-white px-3 py-1 text-xs font-bold text-roast" onClick={() => setMode('reopen')}><RotateCcw className="h-3.5 w-3.5" /> Reopen</button>}
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <label className="label" htmlFor={`r-${a.id}`}>Reason to {mode} (required)</label>
          <textarea id={`r-${a.id}`} className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus
            placeholder={mode === 'approve' ? 'e.g. Stayed to receive the delivery' : mode === 'reject' ? 'e.g. Came early without being asked' : 'e.g. Got a doctor’s note'} />
          {err && <p className="text-xs text-alert" role="alert">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary !py-1 text-sm" disabled={busy} onClick={submit}>{busy ? 'Saving…' : `Confirm ${mode}`}</button>
            <button className="btn-ghost !py-1 text-sm" onClick={() => { setMode(null); setErr(null) }}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  )
}

/* ---------------- settings ---------------- */
function SettingsCard({ settings, open, setOpen, onSaved }: { settings: Settings | null; open: boolean; setOpen: (b: boolean) => void; onSaved: () => void }) {
  const { business } = useBusiness()
  const [f, setF] = useState({ pay_period: '', week_start: '1', tolerance: '', multiplier: '', brk: '', after: '0' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    setF({
      pay_period: settings?.pay_period ?? '', week_start: String(settings?.week_start ?? 1), tolerance: settings?.tolerance_minutes?.toString() ?? '',
      multiplier: settings?.overtime_multiplier?.toString() ?? '', brk: settings?.unpaid_break_minutes?.toString() ?? '', after: String(settings?.break_after_hours ?? 0),
    })
  }, [settings])
  const complete = !!settings?.pay_period && settings.tolerance_minutes !== null && settings.overtime_multiplier !== null
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null)
    const tol = Number(f.tolerance), mult = Number(f.multiplier), brk = f.brk.trim() === '' ? null : Number(f.brk), after = Number(f.after || 0)
    if (!f.pay_period) return setMsg({ ok: false, text: 'Choose how often you pay.' })
    if (f.tolerance.trim() === '' || !Number.isInteger(tol) || tol < 0 || tol > 120) return setMsg({ ok: false, text: 'Grace period: a whole number of minutes from 0 to 120.' })
    if (f.multiplier.trim() === '' || !(mult >= 1 && mult <= 3)) return setMsg({ ok: false, text: 'Overtime rate: a number from 1 to 3 (e.g. 1.25 for 125%).' })
    if (brk !== null && !(Number.isInteger(brk) && brk >= 0 && brk <= 240)) return setMsg({ ok: false, text: 'Unpaid break: whole minutes from 0 to 240, or leave it blank.' })
    const { error } = await supabase.from('payroll_settings').upsert({
      business_id: business.id, pay_period: f.pay_period, week_start: Number(f.week_start), tolerance_minutes: tol, overtime_multiplier: mult,
      unpaid_break_minutes: brk, break_after_hours: after, updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id' })
    if (error) setMsg({ ok: false, text: errorMessage(error) }); else { setMsg({ ok: true, text: 'Saved.' }); onSaved(); setOpen(false) }
  }
  return (
    <section className="card p-4">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="flex items-center gap-2 font-display text-lg text-maroon"><Settings2 className="h-5 w-5" /> Payroll settings</span>
        <span className={`text-xs font-bold ${complete ? 'text-leaf' : 'text-alert'}`}>{complete ? 'Set' : 'Needs your decisions'}</span>
      </button>
      {!complete && !open && <p className="mt-1 text-sm text-alert">Payroll can’t be worked out until these are set.</p>}
      {open && (
        <form className="mt-3 grid gap-4 sm:grid-cols-2" onSubmit={save}>
          <p className="text-sm text-sepia sm:col-span-2">These are <b>your café’s policies</b>. HWYL doesn’t assume any of them. If you’re unsure what the law or your contracts require, check with your accountant.</p>
          <div>
            <label className="label" htmlFor="ps-period">How often do you pay?</label>
            <select id="ps-period" className="input" value={f.pay_period} onChange={set('pay_period')}>
              <option value="">Choose…</option><option value="semi_monthly">Twice a month (1–15, 16–end)</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option>
            </select>
          </div>
          {f.pay_period === 'weekly' && (
            <div><label className="label" htmlFor="ps-week">Week starts on</label>
              <select id="ps-week" className="input" value={f.week_start} onChange={set('week_start')}>{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
          )}
          <div>
            <label className="label" htmlFor="ps-tol">Grace period (minutes)</label>
            <input id="ps-tol" className="input" inputMode="numeric" placeholder="e.g. 10" value={f.tolerance} onChange={set('tolerance')} />
            <p className="mt-1 text-xs text-sepia">Arriving or leaving within this many minutes of the schedule is ignored and paid as scheduled. Anything more goes to you for approval.</p>
          </div>
          <div>
            <label className="label" htmlFor="ps-mult">Overtime pay rate (× hourly rate)</label>
            <input id="ps-mult" className="input" inputMode="decimal" placeholder="e.g. 1.25" value={f.multiplier} onChange={set('multiplier')} />
            <p className="mt-1 text-xs text-sepia">Applied only to overtime you approve. 1 = normal rate, 1.25 = 125%.</p>
          </div>
          <div>
            <label className="label" htmlFor="ps-brk">Unpaid break per shift (minutes)</label>
            <input id="ps-brk" className="input" inputMode="numeric" placeholder="Leave blank if breaks are paid" value={f.brk} onChange={set('brk')} />
            <p className="mt-1 text-xs text-sepia">HWYL doesn’t record breaks. Leave blank and nothing is deducted.</p>
          </div>
          {f.brk.trim() !== '' && (
            <div><label className="label" htmlFor="ps-after">…only for shifts of at least (hours)</label>
              <input id="ps-after" className="input" inputMode="decimal" value={f.after} onChange={set('after')} /></div>
          )}
          {msg && <p className={`text-sm sm:col-span-2 ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2"><button className="btn-primary">Save settings</button></div>
        </form>
      )}
    </section>
  )
}

/* ================= Pay rates (inside Jun → Staff → person, Admin only) ================= */
export function PayRates({ employeeId, employeeName }: { employeeId: string; employeeName: string }) {
  const { business } = useBusiness()
  const today = manilaToday()
  const [rates, setRates] = useState<{ id: string; hourly_rate: number; effective_date: string; note: string | null }[] | null>(null)
  const [rate, setRate] = useState('')
  const [from, setFrom] = useState(today)
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('pay_rates').select('id, hourly_rate, effective_date, note').eq('employee_id', employeeId).order('effective_date', { ascending: false })
    if (error) { setMsg({ ok: false, text: /pay_rates|schema cache/.test(error.message) ? 'Run 0017_cafe_manager_payroll.sql to turn on pay rates.' : errorMessage(error) }); return }
    setRates((data ?? []).map((r) => ({ ...r, hourly_rate: Number(r.hourly_rate) })))
  }, [employeeId])
  useEffect(() => { load() }, [load])
  const current = rates?.find((r) => r.effective_date <= today)

  async function add(e: React.FormEvent) {
    e.preventDefault(); setMsg(null)
    const v = Math.round(Number(rate.replace(/,/g, '')) * 100) / 100
    if (!(v > 0 && v <= 100000)) return setMsg({ ok: false, text: 'Enter an hourly rate above ₱0.' })
    const { error } = await supabase.from('pay_rates').insert({ business_id: business.id, employee_id: employeeId, hourly_rate: v, effective_date: from, note: note.trim() || null })
    if (error) setMsg({ ok: false, text: /duplicate|unique/.test(error.message) ? 'There’s already a rate starting that day.' : errorMessage(error) })
    else { setRate(''); setNote(''); setMsg({ ok: true, text: 'Rate saved.' }); load(); emitDataChanged() }
  }
  async function remove(id: string) {
    const { error } = await supabase.from('pay_rates').delete().eq('id', id)
    if (error) setMsg({ ok: false, text: errorMessage(error) }); else { load(); emitDataChanged() }
  }
  return (
    <section className="mt-5 border-t border-latte pt-4">
      <h3 className="font-display text-lg text-maroon">Pay rate <span className="font-sans text-xs font-bold uppercase text-sepia">Admin only</span></h3>
      <p className="mt-1 break-words text-sm text-roast">{current ? <>Current: <b>{formatPeso(current.hourly_rate)}/hour</b> since {fmtDay(current.effective_date, { month: 'short', day: 'numeric', year: 'numeric' })}</> : `${employeeName} has no pay rate yet, so payroll can’t calculate their pay.`}</p>
      {rates && rates.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {rates.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-cream/60 px-2 py-1">
              <span className="tabular-nums font-bold">{formatPeso(r.hourly_rate)}/h</span>
              <span className="text-xs text-sepia">from {fmtDay(r.effective_date, { month: 'short', day: 'numeric', year: 'numeric' })}{r.note ? ` · ${r.note}` : ''}</span>
              {r.effective_date > today && <button className="ml-auto text-xs font-bold text-alert" onClick={() => remove(r.id)}>Remove (not started)</button>}
            </li>
          ))}
        </ul>
      )}
      <form className="mt-3 grid gap-2 sm:grid-cols-3" onSubmit={add}>
        <div><label className="label" htmlFor="rate-v">Hourly rate (₱)</label><input id="rate-v" className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></div>
        <div><label className="label" htmlFor="rate-d">Starts on</label><input id="rate-d" className="input" type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="rate-n">Note (optional)</label><input id="rate-n" className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <p className="text-xs text-sepia sm:col-span-2">Rates already in use stay as history for past payroll. To change pay, add a new rate with a new start date.</p>
        <div className="flex justify-end"><button className="btn-primary">Add rate</button></div>
      </form>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
    </section>
  )
}
