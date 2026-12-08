import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, LogIn, LogOut, Plus, SkipForward, Undo2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, manilaToday } from '../lib/format'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { ErrorState, LoadingState } from '../components/States'
import { addDays } from '../sales/periods'
import { ATT_STATUS, CHECKLIST_LABEL, SEVERITY, clock, empName, fmtDay, hhmm, type AttStatus, type Attendance, type ChecklistType, type Employee, type Incident, type OpTask, type Shift } from './data'

interface Summary { status: string | null; tasks: { total: number; done: number; skipped: number }; staff: { scheduled: number; present: number; late: number; absent: number; on_leave: number }; incidents: { open: number; today: number }; maintenance_due: number; has_note: boolean }

const STATUS_OPTS = [
  { v: 'open', label: 'Open', cls: 'bg-leaf text-white' }, { v: 'limited', label: 'Limited service', cls: 'bg-amber text-espresso' }, { v: 'closed', label: 'Closed', cls: 'bg-alert text-white' },
]

export default function TodayTab({ employees, onReportIncident }: { employees: Employee[]; onReportIncident: () => void }) {
  const { business, role } = useBusiness()
  const { user } = useAuth()
  const canEdit = role !== 'staff'
  const today = manilaToday()
  const [date, setDate] = useState(today)
  const [d, setD] = useState<{ sum: Summary; tasks: OpTask[]; shifts: Shift[]; att: Attendance[]; incidents: Incident[]; note: { id: string; content: string } | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [noteMsg, setNoteMsg] = useState<string | null>(null)
  const [newTask, setNewTask] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      if (canEdit && date >= today) {
        const { error } = await supabase.rpc('ensure_operational_tasks', { p_business: business.id, p_date: date })
        if (error) throw error
      }
      const [sum, tasks, shifts, att, inc, nt] = await Promise.all([
        supabase.rpc('operations_daily_summary', { p_business: business.id, p_date: date }),
        supabase.from('operational_tasks').select('*').eq('business_id', business.id).eq('task_date', date).order('created_at'),
        supabase.from('employee_schedules').select('*').eq('business_id', business.id).eq('shift_date', date).order('start_time'),
        supabase.from('attendance_records').select('*').eq('business_id', business.id).eq('work_date', date),
        supabase.from('operational_incidents').select('*').eq('business_id', business.id).neq('status', 'resolved').order('occurred_at', { ascending: false }).limit(10),
        supabase.from('daily_notes').select('id, content').eq('business_id', business.id).eq('scope', 'business').eq('note_date', date).eq('user_id', user?.id ?? '').maybeSingle(),
      ])
      for (const r of [sum, tasks, shifts, att, inc, nt]) if (r.error) throw r.error
      setError(null)
      setD({ sum: sum.data as Summary, tasks: tasks.data as OpTask[], shifts: shifts.data as Shift[], att: att.data as Attendance[], incidents: inc.data as Incident[], note: nt.data })
      setNote(nt.data?.content ?? '')
    } catch (e) {
      const m = errorMessage(e)
      setError(/ensure_operational_tasks|operations_daily_summary|schema cache/.test(m) ? 'Run 0014_finance_inventory_operations.sql in Supabase to turn on the daily board.' : m)
    }
  }, [business.id, date, today, canEdit, user?.id])
  useEffect(() => { setD(null); load() }, [load])
  useDataChanged(load)

  async function act(key: string, fn: () => PromiseLike<{ error: unknown }>) {
    setBusy(key)
    const { error } = await fn()
    setBusy(null)
    if (error) setError(errorMessage(error)); else { emitDataChanged() }
  }

  const setStatus = (status: string) => act('status', () => supabase.from('daily_operating_status').upsert({
    business_id: business.id, status_date: date, status,
    ...(status === 'open' ? { opened_at: new Date().toISOString() } : status === 'closed' ? { closed_at: new Date().toISOString() } : {}),
  }, { onConflict: 'business_id,status_date' }))

  const setTask = (t: OpTask, status: OpTask['status']) => act(t.id, () => supabase.from('operational_tasks').update({ status, completed_at: status === 'done' ? new Date().toISOString() : null }).eq('id', t.id))
  const assign = (t: OpTask, who: string) => act(t.id, () => supabase.from('operational_tasks').update({ assigned_to: who || null }).eq('id', t.id))
  const addTask = async () => {
    if (!newTask.trim()) return
    await act('new', () => supabase.from('operational_tasks').insert({ business_id: business.id, task_date: date, checklist_type: 'custom', title: newTask.trim() }))
    setNewTask('')
  }

  function attFor(e: Employee) { return d?.att.find((a) => a.employee_id === e.id) }
  function shiftFor(e: Employee) { return d?.shifts.find((s) => s.employee_id === e.id) }
  const clockIn = (e: Employee) => {
    const sh = shiftFor(e)
    const now = new Date()
    let status: AttStatus = 'present'
    if (sh && date === today) {
      const start = new Date(`${date}T${sh.start_time}+08:00`)
      if (now.getTime() - start.getTime() > 10 * 60_000) status = 'late'
    }
    return act(`in-${e.id}`, () => supabase.from('attendance_records').upsert({ business_id: business.id, employee_id: e.id, schedule_id: sh?.id ?? null, work_date: date, clock_in: now.toISOString(), status }, { onConflict: 'employee_id,work_date' }))
  }
  const clockOut = (a: Attendance) => act(`out-${a.id}`, () => supabase.from('attendance_records').update({ clock_out: new Date().toISOString() }).eq('id', a.id))
  const setAtt = (e: Employee, status: AttStatus) => {
    const a = attFor(e)
    return act(`st-${e.id}`, () => a
      ? supabase.from('attendance_records').update({ status }).eq('id', a.id)
      : supabase.from('attendance_records').insert({ business_id: business.id, employee_id: e.id, schedule_id: shiftFor(e)?.id ?? null, work_date: date, status }))
  }

  async function saveNote() {
    if (!user) return
    setNoteMsg(null)
    const res = d?.note
      ? note.trim() ? await supabase.from('daily_notes').update({ content: note.trim() }).eq('id', d.note.id) : await supabase.from('daily_notes').delete().eq('id', d.note.id)
      : note.trim() ? await supabase.from('daily_notes').insert({ user_id: user.id, business_id: business.id, scope: 'business', note_date: date, content: note.trim() }) : { error: null }
    if (res.error) setNoteMsg(errorMessage(res.error)); else { setNoteMsg('Saved.'); emitDataChanged() }
  }

  const roster = employees.filter((e) => e.employment_status === 'active' || d?.att.some((a) => a.employee_id === e.id))
  const scheduledFirst = [...roster].sort((a, b) => Number(Boolean(shiftFor(b))) - Number(Boolean(shiftFor(a))))
  const groups = (['opening', 'cleaning', 'closing', 'custom'] as ChecklistType[]).map((t) => ({ t, list: d?.tasks.filter((x) => x.checklist_type === t) ?? [] })).filter((g) => g.list.length)

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center justify-between gap-1">
          <button className="btn-ghost shrink-0 !px-2" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><ChevronLeft className="h-5 w-5" /></button>
          <div className="min-w-0 text-center">
            <div className="break-words font-display text-xl leading-tight text-espresso">{fmtDay(date, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
            <div className="text-xs text-sepia">{date === today ? 'Today' : date < today ? 'Past day (read the record, fix if needed)' : 'Upcoming'}</div>
          </div>
          <button className="btn-ghost shrink-0 !px-2" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><ChevronRight className="h-5 w-5" /></button>
        </div>
        {date !== today && <button className="btn-ghost text-sm" onClick={() => setDate(today)}>Back to today</button>}
        <input type="date" className="input w-full sm:ml-auto sm:w-auto" aria-label="Choose a day" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !d && <LoadingState label="Opening the day’s board…" />}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className="card col-span-2 p-4">
              <div className="text-xs font-bold uppercase text-sepia">Café status</div>
              <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Café status">
                {STATUS_OPTS.map((o) => (
                  <button key={o.v} disabled={!canEdit || busy === 'status'} onClick={() => setStatus(o.v)} aria-pressed={d.sum.status === o.v}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${d.sum.status === o.v ? o.cls : 'border border-latte bg-white text-roast'}`}>{o.label}</button>
                ))}
              </div>
              {!d.sum.status && <div className="mt-1 text-[11px] text-sepia">Not set yet</div>}
            </div>
            <div className="card p-4"><div className="text-xs font-bold uppercase text-sepia">Checklist</div><div className="font-display text-2xl text-espresso">{d.sum.tasks.done}/{d.sum.tasks.total}</div><div className="text-[11px] text-sepia">{d.sum.tasks.skipped ? `${d.sum.tasks.skipped} skipped` : 'tasks done'}</div></div>
            <div className="card p-4"><div className="text-xs font-bold uppercase text-sepia">Staff in</div><div className="font-display text-2xl text-espresso">{d.sum.staff.present}<span className="text-base text-sepia"> / {d.sum.staff.scheduled} scheduled</span></div><div className="text-[11px] text-sepia">{d.sum.staff.late} late · {d.sum.staff.absent} absent</div></div>
            <div className="card p-4"><div className="text-xs font-bold uppercase text-sepia">Open incidents</div><div className={`font-display text-2xl ${d.sum.incidents.open ? 'text-alert' : 'text-leaf'}`}>{d.sum.incidents.open}</div><div className="text-[11px] text-sepia">{d.sum.maintenance_due ? `${d.sum.maintenance_due} maintenance due soon` : 'no maintenance due'}</div></div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <section className="card p-4">
              <h3 className="font-display text-lg text-maroon">Checklists</h3>
              {groups.length === 0 && <p className="mt-2 text-sm text-sepia">{date < today ? 'No checklist was recorded this day.' : 'No checklist tasks. Add some in the Checklists tab.'}</p>}
              {groups.map((g) => {
                const done = g.list.filter((x) => x.status === 'done').length
                return (
                  <div key={g.t} className="mt-3">
                    <div className="flex items-center justify-between text-sm font-bold text-roast"><span>{CHECKLIST_LABEL[g.t]}</span><span className="text-xs text-sepia">{done}/{g.list.length}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-latte/60"><div className="h-full rounded-full bg-leaf" style={{ width: `${(done / g.list.length) * 100}%` }} /></div>
                    <ul className="mt-2 space-y-1">
                      {g.list.map((t) => (
                        <li key={t.id} className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${t.status === 'done' ? 'border-leaf/30 bg-leaf/5' : t.status === 'skipped' ? 'border-latte bg-cream/40' : 'border-latte bg-white'}`}>
                          <button disabled={!canEdit || busy === t.id} onClick={() => setTask(t, t.status === 'done' ? 'pending' : 'done')} aria-label={t.status === 'done' ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`}
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${t.status === 'done' ? 'border-leaf bg-leaf text-white' : 'border-caramel bg-white'}`}>{t.status === 'done' && <Check className="h-4 w-4" />}</button>
                          <span className={`min-w-0 flex-1 text-sm ${t.status === 'done' ? 'text-sepia line-through' : t.status === 'skipped' ? 'text-sepia italic' : 'text-espresso'}`}>
                            {t.title}{t.status === 'skipped' && ' (skipped)'}{t.status === 'done' && t.completed_at && <span className="ml-1 text-[11px] not-italic no-underline">· {clock(t.completed_at)}</span>}
                          </span>
                          <select aria-label={`Who does “${t.title}”`} className="rounded-lg border border-latte bg-white px-1.5 py-0.5 text-xs" disabled={!canEdit} value={t.assigned_to ?? ''} onChange={(e) => assign(t, e.target.value)}>
                            <option value="">Anyone</option>{employees.filter((e) => e.employment_status === 'active' || e.id === t.assigned_to).map((e) => <option key={e.id} value={e.id}>{empName(e)}</option>)}
                          </select>
                          {canEdit && t.status === 'pending' && <button className="rounded p-1 text-sepia hover:text-roast" aria-label={`Skip “${t.title}”`} title="Skip today" onClick={() => setTask(t, 'skipped')}><SkipForward className="h-4 w-4" /></button>}
                          {canEdit && t.status === 'skipped' && <button className="rounded p-1 text-sepia hover:text-roast" aria-label={`Undo skip “${t.title}”`} onClick={() => setTask(t, 'pending')}><Undo2 className="h-4 w-4" /></button>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
              {canEdit && (
                <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); addTask() }}>
                  <input className="input" placeholder="Add a one-off task for this day" value={newTask} onChange={(e) => setNewTask(e.target.value)} aria-label="New task" />
                  <button className="btn-ghost border border-latte" disabled={!newTask.trim() || busy === 'new'}><Plus className="h-4 w-4" /> Add</button>
                </form>
              )}
            </section>

            <div className="space-y-4">
              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">Attendance</h3>
                {roster.length === 0 && <p className="mt-2 text-sm text-sepia">Add your team in the Staff tab.</p>}
                <ul className="mt-2 divide-y divide-latte/60">
                  {scheduledFirst.map((e) => {
                    const a = attFor(e), sh = shiftFor(e)
                    return (
                      <li key={e.id} className="flex flex-wrap items-center gap-2 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-espresso">{empName(e)}</div>
                          <div className="text-[11px] text-sepia">{sh ? `Shift ${hhmm(sh.start_time)}–${hhmm(sh.end_time)}` : 'Not scheduled'}{a?.clock_in && ` · in ${clock(a.clock_in)}`}{a?.clock_out && ` · out ${clock(a.clock_out)}`}</div>
                        </div>
                        {a && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ATT_STATUS[a.status].cls}`}>{ATT_STATUS[a.status].label}</span>}
                        {canEdit && !a?.clock_in && date === today && <button className="rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast" disabled={busy === `in-${e.id}`} onClick={() => clockIn(e)}><LogIn className="mr-1 inline h-3.5 w-3.5" />In</button>}
                        {canEdit && a?.clock_in && !a.clock_out && date === today && <button className="rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast" disabled={busy === `out-${a.id}`} onClick={() => clockOut(a)}><LogOut className="mr-1 inline h-3.5 w-3.5" />Out</button>}
                        {canEdit && (
                          <select aria-label={`Attendance for ${empName(e)}`} className="rounded-lg border border-latte bg-white px-1 py-1 text-xs" value="" onChange={(ev) => ev.target.value && setAtt(e, ev.target.value as AttStatus)}>
                            <option value="">Mark…</option>{(Object.keys(ATT_STATUS) as AttStatus[]).map((s) => <option key={s} value={s}>{ATT_STATUS[s].label}</option>)}
                          </select>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>

              <section className="card p-4">
                <div className="flex items-center justify-between"><h3 className="font-display text-lg text-maroon">Open incidents</h3>{canEdit && <button className="btn-ghost !py-1 text-sm" onClick={onReportIncident}><Plus className="h-4 w-4" /> Report</button>}</div>
                {d.incidents.length === 0 ? <p className="mt-1 text-sm text-sepia">Nothing open.</p> : (
                  <ul className="mt-2 space-y-1.5">{d.incidents.map((i) => <li key={i.id} className="flex items-center gap-2 text-sm"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY[i.severity]}`}>{i.severity}</span><span className="truncate">{i.title}</span></li>)}</ul>
                )}
              </section>

              <section className="card p-4">
                <h3 className="font-display text-lg text-maroon">Manager’s note</h3>
                <textarea className="input mt-2" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="How did the day go? Anything the next shift should know?" aria-label="Manager’s note" />
                <div className="mt-2 flex items-center justify-end gap-2">{noteMsg && <span className="text-xs text-sepia" role="status">{noteMsg}</span>}<button className="btn-primary !py-1.5 text-sm" onClick={saveNote}>Save note</button></div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
