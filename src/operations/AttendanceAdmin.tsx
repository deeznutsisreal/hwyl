import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, History, Pencil, Plus, ShieldCheck, Smartphone, Wifi, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { addDays } from '../sales/periods'
import { AttendanceNetworkError, callAttendance, fromManilaInput, manilaDateTime, manilaTime, toManilaInput } from '../lib/attendanceApi'
import { ATT_STATUS, empName, fmtDay, hoursBetween, type AttStatus, type Attendance, type Employee } from './data'

interface Edit {
  id: string; attendance_id: string | null; employee_id: string; employee_name: string; work_date: string; action: 'created' | 'corrected' | 'deleted'
  old_clock_in: string | null; old_clock_out: string | null; new_clock_in: string | null; new_clock_out: string | null
  reason: string; edited_by: string | null; editor_name: string; edited_at: string
}

const MIGRATION_HINT = 'Run 0016_staff_attendance.sql in Supabase to turn on staff attendance and corrections.'
const friendly = (m: string) => (/attendance_edit_history|correct_attendance|attendance_settings|schema cache|clock_in_source/.test(m) ? MIGRATION_HINT : m)

/* ================= Admin attendance view ================= */
export function AttendanceTab({ employees }: { employees: Employee[] }) {
  const { business, role } = useBusiness()
  const canEdit = role === 'owner' || role === 'manager'
  const today = manilaToday()
  const [from, setFrom] = useState(addDays(today, -13))
  const [to, setTo] = useState(today)
  const [who, setWho] = useState('')
  const [rows, setRows] = useState<Attendance[] | null>(null)
  const [edits, setEdits] = useState<Edit[]>([])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ record: Attendance | null } | null>(null)
  const [showHistory, setShowHistory] = useState(false)

  const load = useCallback(async () => {
    let q = supabase.from('attendance_records').select('*').eq('business_id', business.id).gte('work_date', from).lte('work_date', to)
      .order('work_date', { ascending: false }).order('clock_in', { ascending: true })
    if (who) q = q.eq('employee_id', who)
    const [a, h] = await Promise.all([q, supabase.rpc('attendance_edit_history', { p_business: business.id, p_from: from, p_to: to, p_employee: who || null })])
    if (a.error) { setError(friendly(errorMessage(a.error))); return }
    setError(null); setRows(a.data as Attendance[])
    setEdits(h.error ? [] : (h.data as Edit[]))
  }, [business.id, from, to, who])
  useEffect(() => { setRows(null); load() }, [load])
  useDataChanged(load)

  const byId = (id: string) => employees.find((e) => e.id === id)
  const editsFor = (id: string) => edits.filter((x) => x.attendance_id === id)
  const totals = useMemo(() => {
    const t = new Map<string, { hours: number; days: number; late: number; absent: number }>()
    for (const r of rows ?? []) {
      const x = t.get(r.employee_id) ?? { hours: 0, days: 0, late: 0, absent: 0 }
      const h = hoursBetween(r.clock_in, r.clock_out)
      if (h) x.hours += h
      if (['present', 'late', 'half_day'].includes(r.status)) x.days++
      if (r.status === 'late') x.late++
      if (r.status === 'absent') x.absent++
      t.set(r.employee_id, x)
    }
    return [...t.entries()]
  }, [rows])

  const quick = (f: string, t: string) => { setFrom(f); setTo(t) }
  const source = (s: Attendance['clock_in_source']) => (s === 'staff_app' ? 'Staff phone' : s === 'manager' ? 'Manager' : '')

  function exportCsv() {
    if (!rows) return
    downloadCsv(`hwyl-attendance-${from}-to-${to}.csv`, toCsv(
      ['Date', 'Staff', 'Status', 'Clock in (Manila)', 'Clock out (Manila)', 'Hours', 'Clock-in by', 'Clock-out by', 'Corrections', 'Clock in (UTC)', 'Clock out (UTC)'],
      rows.map((r) => [r.work_date, byId(r.employee_id)?.full_name, ATT_STATUS[r.status].label, manilaTime(r.clock_in), manilaTime(r.clock_out),
        hoursBetween(r.clock_in, r.clock_out)?.toFixed(2), source(r.clock_in_source), source(r.clock_out_source), editsFor(r.id).length, r.clock_in, r.clock_out]),
    ))
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick dates">
          {[['Today', today, today], ['Yesterday', addDays(today, -1), addDays(today, -1)], ['Last 7 days', addDays(today, -6), today], ['Last 14 days', addDays(today, -13), today], ['Last 30 days', addDays(today, -29), today]].map(([l, f, t]) => (
            <button key={l} onClick={() => quick(f, t)} aria-pressed={from === f && to === t}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${from === f && to === t ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast'}`}>{l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <div className="col-span-2 sm:min-w-[200px]"><label className="label" htmlFor="a-who">Staff</label><select id="a-who" className="input" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></div>
          <div><label className="label" htmlFor="a-from">From</label><input id="a-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
          <div><label className="label" htmlFor="a-to">To</label><input id="a-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
          <div className="col-span-2 flex flex-wrap gap-2 sm:ml-auto">
            {canEdit && <button className="btn-ghost border border-latte" onClick={() => setEditing({ record: null })}><Plus className="h-4 w-4" /> Add missing record</button>}
            <button className="btn-ghost border border-latte" disabled={!rows?.length} onClick={exportCsv}><Download className="h-4 w-4" /> Export</button>
          </div>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && rows.length === 0 && <EmptyState title="No attendance recorded in these dates">Staff clock in on their phones at /staff, or you can clock them in on the Today board.</EmptyState>}
      {rows && rows.length > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {totals.map(([id, t]) => (
              <div key={id} className="card min-w-0 p-3"><div className="break-words font-bold text-espresso">{empName(byId(id))}</div><div className="text-sm text-roast">{t.hours.toFixed(1)} h clocked · {t.days} day{t.days === 1 ? '' : 's'}</div><div className="text-xs text-sepia">{t.late} late · {t.absent} absent</div></div>
            ))}
          </div>

          {/* Phones: one card per record */}
          <ul className="space-y-2 md:hidden">
            {rows.map((r) => {
              const h = hoursBetween(r.clock_in, r.clock_out), n = editsFor(r.id).length
              return (
                <li key={r.id} className="card p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="break-words font-bold text-espresso">{empName(byId(r.employee_id))}</div>
                      <div className="text-xs text-sepia">{fmtDay(r.work_date)}</div>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${ATT_STATUS[r.status as AttStatus].cls}`}>{ATT_STATUS[r.status as AttStatus].label}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
                    <div><div className="text-[11px] uppercase text-sepia">In</div><div className="tabular-nums">{manilaTime(r.clock_in)}</div></div>
                    <div><div className="text-[11px] uppercase text-sepia">Out</div><div className="tabular-nums">{r.clock_in && !r.clock_out ? <span className="text-alert">still in</span> : manilaTime(r.clock_out)}</div></div>
                    <div><div className="text-[11px] uppercase text-sepia">Hours</div><div className="tabular-nums">{h === null ? '–' : h.toFixed(2)}</div></div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-sepia">
                    {r.clock_in_source === 'staff_app' && <span className="flex items-center gap-1"><Smartphone className="h-3 w-3" />staff phone</span>}
                    {n > 0 && <span className="rounded bg-amber/25 px-1.5 font-bold text-roast">corrected ×{n}</span>}
                    {canEdit && <button className="ml-auto flex items-center gap-1 rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast" onClick={() => setEditing({ record: r })}><Pencil className="h-3 w-3" /> Correct times</button>}
                  </div>
                </li>
              )
            })}
          </ul>

          {/* Wider screens: table */}
          <div className="card hidden overflow-x-auto p-0 md:block">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="border-b border-latte text-left text-xs uppercase text-sepia"><th className="p-3">Date</th><th className="p-3">Staff</th><th className="p-3">Status</th><th className="p-3">In</th><th className="p-3">Out</th><th className="p-3 text-right">Hours</th><th className="p-3">Recorded by</th><th className="p-3" /></tr></thead>
              <tbody>{rows.map((r) => {
                const h = hoursBetween(r.clock_in, r.clock_out), n = editsFor(r.id).length
                return (
                  <tr key={r.id} className="border-b border-latte/60 align-top">
                    <td className="whitespace-nowrap p-3">{fmtDay(r.work_date)}</td>
                    <td className="max-w-[14rem] break-words p-3 font-bold">{empName(byId(r.employee_id))}</td>
                    <td className="p-3"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${ATT_STATUS[r.status as AttStatus].cls}`}>{ATT_STATUS[r.status as AttStatus].label}</span></td>
                    <td className="whitespace-nowrap p-3 tabular-nums">{manilaTime(r.clock_in)}</td>
                    <td className="whitespace-nowrap p-3 tabular-nums">{r.clock_in && !r.clock_out ? <span className="text-xs text-alert">not clocked out</span> : manilaTime(r.clock_out)}</td>
                    <td className="p-3 text-right tabular-nums">{h === null ? '–' : h.toFixed(2)}</td>
                    <td className="p-3 text-xs text-sepia">
                      {[source(r.clock_in_source), source(r.clock_out_source)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' / ') || '–'}
                      {n > 0 && <span className="ml-1 whitespace-nowrap rounded bg-amber/25 px-1.5 font-bold text-roast">corrected ×{n}</span>}
                    </td>
                    <td className="p-3 text-right">{canEdit && <button className="whitespace-nowrap rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast hover:border-caramel" onClick={() => setEditing({ record: r })}><Pencil className="mr-1 inline h-3 w-3" />Correct times</button>}</td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        </>
      )}

      {canEdit && (
        <section className="card p-4">
          <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setShowHistory(!showHistory)} aria-expanded={showHistory}>
            <span className="flex items-center gap-2 font-display text-lg text-maroon"><History className="h-5 w-5" /> Correction history <span className="font-sans text-sm text-sepia">({edits.length})</span></span>
            <span className="text-xs font-bold text-sepia">{showHistory ? 'Hide' : 'Show'}</span>
          </button>
          {showHistory && <EditList edits={edits} empty="No corrections in these dates." />}
        </section>
      )}

      {canEdit && <NetworkCard />}

      <CorrectModal open={editing !== null} record={editing?.record ?? null} history={editing?.record ? editsFor(editing.record.id) : []}
        employees={employees} defaultEmployee={who} onClose={() => setEditing(null)} />
    </div>
  )
}

function EditList({ edits, empty }: { edits: Edit[]; empty: string }) {
  if (!edits.length) return <p className="mt-2 text-sm text-sepia">{empty}</p>
  const span = (a: string | null, b: string | null) => (a ? `${manilaTime(a)} – ${b ? manilaTime(b) : 'open'}` : 'no times')
  return (
    <ul className="mt-3 space-y-2">
      {edits.map((e) => (
        <li key={e.id} className="rounded-xl border border-latte bg-white p-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="break-words font-bold text-espresso">{e.employee_name} · {fmtDay(e.work_date)}</span>
            <span className="text-xs text-sepia">{manilaDateTime(e.edited_at)} by <b className="break-all">{e.editor_name}</b></span>
          </div>
          <div className="mt-1 break-words text-roast">
            {e.action === 'created' ? <>Added: <b>{span(e.new_clock_in, e.new_clock_out)}</b></>
              : e.action === 'deleted' ? <>Removed: <s>{span(e.old_clock_in, e.old_clock_out)}</s></>
              : <><s className="text-sepia">{span(e.old_clock_in, e.old_clock_out)}</s> → <b>{span(e.new_clock_in, e.new_clock_out)}</b></>}
          </div>
          <div className="mt-1 break-words text-xs text-sepia">Reason: “{e.reason}”</div>
        </li>
      ))}
    </ul>
  )
}

/* ================= Correct / add attendance ================= */
function CorrectModal({ open, record, history, employees, defaultEmployee, onClose }: {
  open: boolean; record: Attendance | null; history: Edit[]; employees: Employee[]; defaultEmployee: string; onClose: () => void
}) {
  const [emp, setEmp] = useState('')
  const [day, setDay] = useState('')
  const [cin, setCin] = useState('')
  const [cout, setCout] = useState('')
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setErr(null); setReason('')
    setEmp(record?.employee_id ?? defaultEmployee ?? '')
    setDay(record?.work_date ?? manilaToday())
    setCin(toManilaInput(record?.clock_in)); setCout(toManilaInput(record?.clock_out))
  }, [open, record, defaultEmployee])
  const person = employees.find((e) => e.id === emp)
  const hours = cin && cout ? (Date.parse(fromManilaInput(cout)!) - Date.parse(fromManilaInput(cin)!)) / 3_600_000 : null

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null)
    if (!record && !emp) { setErr('Choose the staff member.'); return }
    if (cout && !cin) { setErr('A clock-out needs a clock-in.'); return }
    if (hours !== null && hours <= 0) { setErr('Clock-out must be after clock-in.'); return }
    if (reason.trim().length < 5) { setErr('Please give a reason (at least 5 characters).'); return }
    setBusy(true)
    const { error } = await supabase.rpc('correct_attendance', {
      p_record: record?.id ?? null, p_employee: record ? null : emp, p_work_date: record ? null : day,
      p_clock_in: fromManilaInput(cin), p_clock_out: fromManilaInput(cout), p_reason: reason.trim(),
    })
    setBusy(false)
    if (error) setErr(friendly(errorMessage(error)))
    else { emitDataChanged(); onClose() }
  }

  return (
    <Modal open={open} onClose={onClose} title={record ? `Correct times: ${empName(person)}` : 'Add a missing attendance record'}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        {record ? (
          <div className="rounded-xl bg-cream/70 p-3 text-sm text-roast sm:col-span-2">
            <div className="break-words font-bold text-espresso">{person?.full_name} · {fmtDay(record.work_date, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
            Recorded now: <b>{manilaTime(record.clock_in)}</b> – <b>{record.clock_in && !record.clock_out ? 'not clocked out' : manilaTime(record.clock_out)}</b>
          </div>
        ) : (
          <>
            <div className="sm:col-span-2"><label className="label" htmlFor="c-emp">Staff member</label>
              <select id="c-emp" className="input" value={emp} onChange={(e) => setEmp(e.target.value)} required><option value="">Choose…</option>{employees.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="c-day">Work day</label><input id="c-day" type="date" className="input" max={manilaToday()} value={day} onChange={(e) => setDay(e.target.value)} required /></div>
          </>
        )}
        <div><label className="label" htmlFor="c-in">Clock in (Manila time)</label><input id="c-in" type="datetime-local" className="input" value={cin} onChange={(e) => setCin(e.target.value)} /></div>
        <div><label className="label" htmlFor="c-out">Clock out (Manila time)</label><input id="c-out" type="datetime-local" className="input" value={cout} min={cin || undefined} onChange={(e) => setCout(e.target.value)} />
          {cout && <button type="button" className="mt-1 text-xs font-bold text-sepia underline" onClick={() => setCout('')}>Clear (still working)</button>}</div>
        {hours !== null && hours > 0 && <p className="text-sm text-roast sm:col-span-2">Shift length: <b>{hours.toFixed(2)} h</b></p>}
        <div className="sm:col-span-2">
          <label className="label" htmlFor="c-reason">Reason for the change (required)</label>
          <textarea id="c-reason" className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Forgot to clock out after closing; confirmed with CCTV" required />
          <p className="mt-1 text-xs text-sepia">Saved permanently with the old and new times, your name, and the date and time of the change.</p>
        </div>
        {err && <p className="flex gap-1.5 text-sm text-alert sm:col-span-2" role="alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{err}</p>}
        <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : record ? 'Save correction' : 'Add record'}</button>
        </div>
        {record && history.length > 0 && (
          <div className="sm:col-span-2"><div className="text-xs font-bold uppercase text-sepia">Earlier corrections to this record</div><EditList edits={history} empty="" /></div>
        )}
      </form>
    </Modal>
  )
}

/* ================= Café network restriction ================= */
interface NetSettings { restrict_to_network: boolean; allowed_networks: string[]; updated_at?: string }

function NetworkCard() {
  const { business } = useBusiness()
  const [s, setS] = useState<NetSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [add, setAdd] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [detect, setDetect] = useState<{ ip: string | null; in_list: boolean; message?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('attendance_settings').select('restrict_to_network, allowed_networks, updated_at').eq('business_id', business.id).maybeSingle()
    if (error) { setError(friendly(errorMessage(error))); return }
    setError(null); setS(data ? { ...data, allowed_networks: (data.allowed_networks ?? []) as string[] } : { restrict_to_network: false, allowed_networks: [] })
  }, [business.id])
  useEffect(() => { load() }, [load])

  async function save(next: NetSettings, okText: string) {
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('attendance_settings').upsert({ business_id: business.id, restrict_to_network: next.restrict_to_network, allowed_networks: next.allowed_networks }, { onConflict: 'business_id' })
    setBusy(false)
    if (error) {
      const m = errorMessage(error)
      setMsg({ ok: false, text: /check constraint|cardinality/.test(m) ? 'Add at least one café network before switching the restriction on.' : /invalid input syntax for type cidr|invalid cidr/i.test(m) ? 'That isn’t a valid IP address or range. Example: 203.0.113.25 or 203.0.113.0/28.' : friendly(m) })
      return false
    }
    setMsg({ ok: true, text: okText }); await load(); return true
  }
  async function runDetect() {
    setDetect(null); setMsg(null)
    try {
      const r = await callAttendance('network_check')
      setDetect(r.ok ? { ip: r.ip ?? null, in_list: !!r.in_list } : { ip: null, in_list: false, message: r.message })
    } catch (e) { setDetect({ ip: null, in_list: false, message: e instanceof AttendanceNetworkError ? e.message : errorMessage(e) }) }
  }

  if (error) return <section className="card p-4"><h3 className="font-display text-lg text-maroon">Café network</h3><p className="mt-1 text-sm text-alert">{error}</p></section>
  if (!s) return null
  const value = add.trim()

  return (
    <section className="card p-4">
      <h3 className="flex items-center gap-2 font-display text-lg text-maroon"><Wifi className="h-5 w-5" /> Café-only attendance</h3>
      <p className="mt-1 text-sm text-roast">When this is on, staff can clock in or out on their phones <b>only while connected to the café’s internet</b>. It doesn’t affect owners or managers, the Today board, or any other part of HWYL.</p>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button role="switch" aria-checked={s.restrict_to_network} aria-label="Only allow attendance from the café network" disabled={busy}
          onClick={() => save({ ...s, restrict_to_network: !s.restrict_to_network }, s.restrict_to_network ? 'Restriction switched off: staff can clock in from anywhere.' : 'Restriction on: staff must be on the café network.')}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${s.restrict_to_network ? 'bg-leaf' : 'bg-latte'} disabled:opacity-50`}>
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${s.restrict_to_network ? 'left-6' : 'left-1'}`} />
        </button>
        <span className="min-w-0 flex-1 text-sm font-bold text-espresso">{s.restrict_to_network ? 'On: café network only' : 'Off: staff can clock in from anywhere'}</span>
      </div>

      <div className="mt-4">
        <div className="text-xs font-bold uppercase tracking-wide text-sepia">Allowed café networks (public IP addresses)</div>
        {s.allowed_networks.length === 0 ? <p className="mt-1 text-sm text-sepia">None yet.</p> : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {s.allowed_networks.map((n) => (
              <li key={n} className="flex max-w-full items-center gap-1 rounded-full border border-latte bg-white px-3 py-1 text-sm font-bold text-roast">
                <span className="break-all">{n.endsWith('/32') || n.endsWith('/128') ? n.replace(/\/(32|128)$/, '') : n}</span>
                <button aria-label={`Remove ${n}`} className="rounded-full p-0.5 text-sepia hover:text-alert" disabled={busy}
                  onClick={() => save({ ...s, allowed_networks: s.allowed_networks.filter((x) => x !== n), restrict_to_network: s.allowed_networks.length > 1 && s.restrict_to_network }, s.allowed_networks.length > 1 ? 'Removed.' : 'Removed. The restriction was switched off because no café network is left.')}>
                  <X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (value && !s.allowed_networks.includes(value)) save({ ...s, allowed_networks: [...s.allowed_networks, value] }, `Added ${value}.`).then((ok) => ok && setAdd('')) }}>
          <input className="input min-w-0 flex-1 basis-48" placeholder="e.g. 203.0.113.25 or 203.0.113.0/28" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Café public IP address or range" maxLength={64} />
          <button className="btn-ghost border border-latte" disabled={!value || busy}><Plus className="h-4 w-4" /> Add</button>
        </form>
      </div>

      <div className="mt-4 rounded-xl bg-cream/70 p-3 text-sm text-roast">
        <button className="btn-ghost border border-latte bg-white !py-1.5 text-sm" onClick={runDetect}><ShieldCheck className="h-4 w-4" /> Detect this device’s network</button>
        {detect && (
          <div className="mt-2 break-words" role="status">
            {detect.ip ? (
              <>The server sees this device’s public IP as <b className="break-all">{detect.ip}</b>{detect.in_list ? ': already allowed ✓' : '.'}
                {!detect.in_list && <button className="ml-2 font-bold text-maroon underline" onClick={() => save({ ...s, allowed_networks: [...s.allowed_networks, detect.ip!] }, `Added ${detect.ip}.`)}>Add it</button>}
                <div className="mt-1 text-xs text-sepia">Only add it if this device is on the <b>café Wi-Fi right now</b> (not mobile data).</div></>
            ) : <span className="text-alert">{detect.message ?? 'The server couldn’t determine this device’s IP reliably, so the restriction would refuse staff. See README → Staff attendance.'}</span>}
          </div>
        )}
        <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-sepia">
          <li>This needs a <b>fixed (static) public IP</b> from your internet provider. If the café’s IP changes, staff will be refused until you add the new one: switch the restriction off if that happens.</li>
          <li>Staff must use the café Wi-Fi, not mobile data. A VPN on the phone will also be refused.</li>
          <li>If the server can’t determine a phone’s IP reliably, it refuses to record and asks a manager to do it.</li>
        </ul>
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
    </section>
  )
}
