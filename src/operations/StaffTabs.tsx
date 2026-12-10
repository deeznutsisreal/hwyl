import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, KeyRound, Plus, Smartphone, Trash2, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, manilaToday } from '../lib/format'
import { AttendanceNetworkError, callAttendance } from '../lib/attendanceApi'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { addDays } from '../sales/periods'
import { empName, fmtDay, hhmm, type Employee, type Shift } from './data'
import { PayRates } from './Payroll'
import { usePerms } from '../lib/permissions'

/* ---------------- Staff directory ---------------- */
export function StaffTab({ employees, loading, error, reload }: { employees: Employee[]; loading: boolean; error: string | null; reload: () => void }) {
  const canPay = usePerms().can('payroll.manage')
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [edit, setEdit] = useState<Employee | 'new' | null>(null)
  const [showAll, setShowAll] = useState(false)
  const blank = { full_name: '', nickname: '', position: '', phone: '', email: '', hire_date: '', employment_status: 'active', notes: '' }
  const [f, setF] = useState(blank)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setErr(null)
    if (edit === 'new') setF(blank)
    else if (edit) setF({ full_name: edit.full_name, nickname: edit.nickname ?? '', position: edit.position ?? '', phone: edit.phone ?? '', email: edit.email ?? '', hire_date: edit.hire_date ?? '', employment_status: edit.employment_status, notes: edit.notes ?? '' })
  }, [edit]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null)
    const row = { business_id: business.id, full_name: f.full_name.trim(), nickname: f.nickname.trim() || null, position: f.position.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, hire_date: f.hire_date || null, employment_status: f.employment_status, notes: f.notes.trim() || null }
    const { error } = edit === 'new' ? await supabase.from('employees').insert(row) : await supabase.from('employees').update(row).eq('id', (edit as Employee).id)
    setBusy(false)
    if (error) setErr(errorMessage(error)); else { setEdit(null); emitDataChanged(); reload() }
  }

  if (loading) return <LoadingState />
  if (error) return <ErrorState message={error} onRetry={reload} />
  const list = employees.filter((e) => showAll || e.employment_status === 'active')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-roast"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show former staff</label>
        {canEdit && <button className="btn-primary ml-auto" onClick={() => setEdit('new')}><UserPlus className="h-4 w-4" /> Add staff</button>}
      </div>
      {list.length === 0 ? <EmptyState title="No staff yet">Add your baristas, cashiers and kitchen team. Then you can schedule shifts, assign checklist tasks and record attendance.</EmptyState> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((e) => (
            <button key={e.id} disabled={!canEdit} onClick={() => setEdit(e)} className="card p-4 text-left hover:border-caramel">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-maroon font-bold text-cream">{e.full_name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}</div>
                <div className="min-w-0">
                  <div className="truncate font-bold text-espresso">{e.full_name}{e.nickname && <span className="font-normal text-sepia"> “{e.nickname}”</span>}</div>
                  <div className="text-xs text-sepia">{e.position || 'No position set'}{e.employment_status !== 'active' && ` · ${e.employment_status}`}{e.user_id && <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-leaf/10 px-1 font-bold text-leaf"><Smartphone className="h-3 w-3" />app login</span>}</div>
                </div>
              </div>
              {(e.phone || e.email) && <div className="mt-2 truncate text-xs text-roast">{[e.phone, e.email].filter(Boolean).join(' · ')}</div>}
            </button>
          ))}
        </div>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add a team member' : 'Edit team member'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="e-name">Full name</label><input id="e-name" className="input" value={f.full_name} onChange={set('full_name')} required /></div>
          <div><label className="label" htmlFor="e-nick">Nickname</label><input id="e-nick" className="input" value={f.nickname} onChange={set('nickname')} /></div>
          <div><label className="label" htmlFor="e-pos">Position</label><input id="e-pos" className="input" value={f.position} onChange={set('position')} placeholder="Barista, cashier…" list="positions" />
            <datalist id="positions"><option>Barista</option><option>Cashier</option><option>Kitchen</option><option>Server</option><option>Supervisor</option></datalist></div>
          <div><label className="label" htmlFor="e-hire">Start date</label><input id="e-hire" className="input" type="date" value={f.hire_date} onChange={set('hire_date')} /></div>
          <div><label className="label" htmlFor="e-phone">Phone</label><input id="e-phone" className="input" value={f.phone} onChange={set('phone')} /></div>
          <div><label className="label" htmlFor="e-email">Email</label><input id="e-email" className="input" type="email" value={f.email} onChange={set('email')} /></div>
          <div><label className="label" htmlFor="e-status">Status</label><select id="e-status" className="input" value={f.employment_status} onChange={set('employment_status')}><option value="active">Active</option><option value="inactive">Inactive</option><option value="terminated">No longer working here</option></select></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="e-notes">Notes</label><textarea id="e-notes" className="input" rows={2} value={f.notes} onChange={set('notes')} /></div>
          {err && <p className="text-sm text-alert sm:col-span-2">{err}</p>}
          <p className="text-xs text-sepia sm:col-span-2">Staff are never deleted, so their attendance history stays. Set them to “No longer working here” instead.</p>
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
        </form>
        {edit && edit !== 'new' && <StaffLogin employee={employees.find((x) => x.id === edit.id) ?? edit} onChanged={reload} />}
        {edit && edit !== 'new' && canPay && <PayRates employeeId={edit.id} employeeName={empName(edit)} />}
      </Modal>
    </div>
  )
}

/** Owner/manager: give a staff member their own attendance login (checked again on the server). */
function StaffLogin({ employee, onChanged }: { employee: Employee; onChanged: () => void }) {
  const [email, setEmail] = useState(employee.email ?? '')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const has = !!employee.user_id

  async function run(action: string, payload: Record<string, unknown>) {
    setBusy(true); setMsg(null)
    try {
      const r = await callAttendance(action, { employee_id: employee.id, ...payload })
      setMsg({ ok: r.ok, text: r.message ?? (r.ok ? 'Done.' : 'That didn’t work.') })
      if (r.ok) { setPw(''); setConfirmRemove(false); emitDataChanged(); onChanged() }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof AttendanceNetworkError ? e.message : errorMessage(e) })
    } finally { setBusy(false) }
  }
  const pwOk = pw.length >= 8 && pw.length <= 72

  return (
    <section className="mt-5 border-t border-latte pt-4">
      <h3 className="flex items-center gap-2 font-display text-lg text-maroon"><Smartphone className="h-5 w-5" /> Attendance login</h3>
      <p className="mt-1 text-sm text-sepia">Lets {empName(employee)} clock in and out on their own phone. They see only their own attendance: no sales, money or other data. Their sign-in page:</p>
      <p className="mt-1 rounded-lg bg-cream px-2 py-1 font-mono text-xs text-roast [overflow-wrap:anywhere]">{window.location.origin}/staff</p>
      {has ? (
        <div className="mt-3 space-y-3">
          <p className="break-words text-sm text-roast">Signs in as <b className="break-all">{employee.login_email ?? 'their email'}</b></p>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (pwOk) run('reset_password', { password: pw }) }}>
            <input className="input min-w-0 flex-1 basis-48" type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="New password for staff login" />
            <button className="btn-ghost border border-latte" disabled={!pwOk || busy}><KeyRound className="h-4 w-4" /> Set new password</button>
          </form>
          {!confirmRemove
            ? <button className="btn-ghost text-sm text-alert" onClick={() => setConfirmRemove(true)} disabled={busy}>Remove login…</button>
            : <div className="flex flex-wrap items-center gap-2 rounded-xl bg-alert/10 p-3 text-sm text-alert">
                <span className="min-w-0 flex-1">They won’t be able to sign in any more. Their attendance history is kept.</span>
                <button className="btn-ghost !py-1 text-sm" onClick={() => setConfirmRemove(false)}>Cancel</button>
                <button className="rounded-lg bg-alert px-3 py-1 text-sm font-bold text-white" disabled={busy} onClick={() => run('remove_login', {})}>Remove login</button>
              </div>}
        </div>
      ) : employee.employment_status !== 'active' ? (
        <p className="mt-2 text-sm text-sepia">Only active staff can have a login.</p>
      ) : (
        <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (pwOk) run('create_login', { email, password: pw }) }}>
          <div><label className="label" htmlFor="sl-email">Login email</label><input id="sl-email" className="input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <div><label className="label" htmlFor="sl-pw">Starting password</label><input id="sl-pw" className="input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8+ characters" required /></div>
          <p className="text-xs text-sepia sm:col-span-2">Give them the password in person. They can change it after signing in. Passwords are stored securely by Supabase (never in plain text), and no email is sent.</p>
          <div className="sm:col-span-2"><button className="btn-primary" disabled={busy || !pwOk || !email.trim()}>{busy ? 'Creating…' : 'Create login'}</button></div>
        </form>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
    </section>
  )
}

/* ---------------- Weekly schedule ---------------- */
const mondayOf = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7))

export function ScheduleTab({ employees }: { employees: Employee[] }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [week, setWeek] = useState(mondayOf(manilaToday()))
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week])
  const [shifts, setShifts] = useState<Shift[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [add, setAdd] = useState<{ employee_id: string; shift_date: string } | null>(null)
  const [f, setF] = useState({ start: '07:00', end: '15:00', position: '', repeat: false })
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('employee_schedules').select('*').eq('business_id', business.id).gte('shift_date', week).lte('shift_date', addDays(week, 6)).order('start_time')
    if (error) { setError(errorMessage(error)); return }
    setError(null); setShifts(data as Shift[])
  }, [business.id, week])
  useEffect(() => { setShifts(null); load() }, [load])
  useDataChanged(load)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!add) return
    setMsg(null)
    if (f.start === f.end) { setMsg('Start and end can’t be the same.'); return }
    const dates = f.repeat ? days.filter((d) => d >= add.shift_date) : [add.shift_date]
    const rows = dates.filter((d) => !shifts?.some((s) => s.employee_id === add.employee_id && s.shift_date === d)).map((d) => ({ business_id: business.id, employee_id: add.employee_id, shift_date: d, start_time: f.start, end_time: f.end, position: f.position.trim() || null }))
    const { error } = await supabase.from('employee_schedules').insert(rows)
    if (error) setMsg(errorMessage(error)); else { setAdd(null); emitDataChanged() }
  }
  async function remove(id: string) { const { error } = await supabase.from('employee_schedules').delete().eq('id', id); if (error) setError(errorMessage(error)); else emitDataChanged() }
  async function copyLastWeek() {
    setMsg(null)
    const { data, error } = await supabase.from('employee_schedules').select('*').eq('business_id', business.id).gte('shift_date', addDays(week, -7)).lte('shift_date', addDays(week, -1))
    if (error) { setError(errorMessage(error)); return }
    const prev = data as Shift[]
    const rows = prev.filter((s) => !shifts?.some((x) => x.employee_id === s.employee_id && x.shift_date === addDays(s.shift_date, 7)))
      .map((s) => ({ business_id: business.id, employee_id: s.employee_id, shift_date: addDays(s.shift_date, 7), start_time: s.start_time, end_time: s.end_time, position: s.position }))
    if (!rows.length) { setMsg(prev.length ? 'Those shifts are already on this week.' : 'Last week had no shifts to copy.'); return }
    const { error: e2 } = await supabase.from('employee_schedules').insert(rows)
    if (e2) setError(errorMessage(e2)); else { setMsg(`Copied ${rows.length} shift${rows.length === 1 ? '' : 's'}.`); emitDataChanged() }
  }

  const people = employees.filter((e) => e.employment_status === 'active' || shifts?.some((s) => s.employee_id === e.id))
  const hours = (s: Shift) => { const [a, b] = [s.start_time, s.end_time].map((t) => { const [h, m] = t.split(':').map(Number); return h + m / 60 }); return b > a ? b - a : b + 24 - a }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <button className="btn-ghost !px-2" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft className="h-5 w-5" /></button>
        <div className="font-display text-lg text-espresso">Week of {fmtDay(week, { month: 'long', day: 'numeric', year: 'numeric' })}</div>
        <button className="btn-ghost !px-2" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight className="h-5 w-5" /></button>
        {canEdit && <button className="btn-ghost ml-auto border border-latte" onClick={copyLastWeek}><Copy className="h-4 w-4" /> Copy last week</button>}
        {msg && <span className="w-full text-sm text-roast" role="status">{msg}</span>}
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!shifts && !error && <LoadingState />}
      {shifts && people.length === 0 && <EmptyState title="No staff to schedule">Add your team in the Staff tab first.</EmptyState>}
      {shifts && people.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[900px] table-fixed text-sm">
            <thead><tr className="border-b border-latte text-xs uppercase text-sepia"><th className="w-36 p-2 text-left">Staff</th>{days.map((d) => <th key={d} className={`p-2 ${d === manilaToday() ? 'text-maroon' : ''}`}>{fmtDay(d)}</th>)}<th className="w-16 p-2 text-right">Hours</th></tr></thead>
            <tbody>
              {people.map((e) => {
                const mine = shifts.filter((s) => s.employee_id === e.id)
                return (
                  <tr key={e.id} className="border-b border-latte/60 align-top">
                    <td className="p-2 font-bold text-espresso">{empName(e)}<div className="text-[11px] font-normal text-sepia">{e.position}</div></td>
                    {days.map((d) => {
                      const s = mine.filter((x) => x.shift_date === d)
                      return (
                        <td key={d} className="p-1">
                          {s.map((x) => (
                            <div key={x.id} className="group mb-1 flex items-center justify-between rounded-lg bg-maroon/10 px-1.5 py-1 text-[11px] font-bold text-maroon">
                              <span>{hhmm(x.start_time)}–{hhmm(x.end_time)}</span>
                              {canEdit && <button className="opacity-60 hover:opacity-100" aria-label={`Remove ${empName(e)}’s shift on ${fmtDay(d)}`} onClick={() => remove(x.id)}><Trash2 className="h-3 w-3" /></button>}
                            </div>
                          ))}
                          {canEdit && <button className="w-full rounded-lg border border-dashed border-latte py-1 text-[11px] text-sepia hover:border-caramel hover:text-roast" aria-label={`Add shift for ${empName(e)} on ${fmtDay(d)}`} onClick={() => { setMsg(null); setAdd({ employee_id: e.id, shift_date: d }) }}><Plus className="mx-auto h-3 w-3" /></button>}
                        </td>
                      )
                    })}
                    <td className="p-2 text-right tabular-nums">{mine.reduce((a, s) => a + hours(s), 0).toFixed(1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={add !== null} onClose={() => setAdd(null)} title={add ? `Shift for ${empName(employees.find((e) => e.id === add.employee_id))} · ${fmtDay(add.shift_date)}` : 'Shift'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="sh-start">Starts</label><input id="sh-start" type="time" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} required /></div>
          <div><label className="label" htmlFor="sh-end">Ends</label><input id="sh-end" type="time" className="input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} required /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="sh-pos">Station (optional)</label><input id="sh-pos" className="input" value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} placeholder="Bar, cashier, kitchen" /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.checked })} /> Same shift every remaining day this week</label>
          <p className="text-xs text-sepia sm:col-span-2">An end time earlier than the start means an overnight shift.</p>
          {msg && <p className="text-sm text-alert sm:col-span-2">{msg}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={() => setAdd(null)}>Cancel</button><button className="btn-primary">Add shift</button></div>
        </form>
      </Modal>
    </div>
  )
}
