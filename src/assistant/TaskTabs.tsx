import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Pause, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { ConfirmDialog } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import TaskForm from './TaskForm'
import TaskRow from './TaskRow'
import {
  OCC_SELECT, TASK_CATEGORIES, addDays, categoryOf, friendly, priorityOf, recurrenceLabel, setOccurrenceStatus, shortDate,
  type Occurrence, type PersonalTask,
} from './data'

// ------------------------------------------------------------------ all tasks

export function TasksTab() {
  const [tasks, setTasks] = useState<PersonalTask[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [show, setShow] = useState<'active' | 'stopped'>('active')
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Partial<PersonalTask> | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [toDelete, setToDelete] = useState<PersonalTask | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('personal_tasks').select('*').order('created_at', { ascending: false })
    if (error) setError(friendly(error)); else { setError(null); setTasks(data as PersonalTask[]) }
  }, [])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const list = useMemo(() => (tasks ?? []).filter((t) =>
    (show === 'active' ? t.is_active && !t.cancelled_at : !t.is_active || t.cancelled_at) &&
    (!cat || t.category === cat) && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))), [tasks, show, cat, q])

  async function setActive(t: PersonalTask, active: boolean) {
    const { error } = await supabase.from('personal_tasks').update({ is_active: active, cancelled_at: null }).eq('id', t.id)
    if (error) setError(friendly(error)); else emitDataChanged()
  }
  async function remove() {
    if (!toDelete) return
    setBusy(true)
    const { error } = await supabase.from('personal_tasks').delete().eq('id', toDelete.id)
    setBusy(false); setToDelete(null)
    if (error) setError(friendly(error)); else emitDataChanged()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex rounded-xl border border-latte bg-white p-0.5">
          {(['active', 'stopped'] as const).map((s) => (
            <button key={s} onClick={() => setShow(s)} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${show === s ? 'bg-maroon text-cream' : 'text-roast'}`}>{s === 'active' ? 'Active' : 'Stopped'}</button>
          ))}
        </div>
        <select className="input !w-auto" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {TASK_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.emoji} {c.label}</option>)}
        </select>
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-sepia/60" />
          <input className="input !pl-9" placeholder="Search tasks…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks" />
        </div>
        <button className="btn-primary" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus className="h-4 w-4" /> New task</button>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!tasks && !error && <LoadingState />}
      {tasks && list.length === 0 && <EmptyState title={show === 'active' ? 'No active tasks' : 'No stopped tasks'} />}
      {list.length > 0 && (
        <ul className="card divide-y divide-latte">
          {list.map((t) => {
            const c = categoryOf(t.category)
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="text-lg" aria-hidden>{c.emoji}</span>
                <div className="min-w-[200px] flex-1">
                  <div className="font-bold text-espresso">{t.title}</div>
                  <div className="text-xs text-sepia">
                    {t.recurrence_type === 'none' ? `One-off · due ${shortDate(t.due_date)}` : `${recurrenceLabel(t)} · from ${shortDate(t.recurrence_start)}${t.recurrence_end ? ` to ${shortDate(t.recurrence_end)}` : ''}`}
                    {' · '}{priorityOf(t.priority).label} priority · created {shortDate(t.created_at.slice(0, 10))}
                  </div>
                </div>
                <div className="flex gap-1">
                  <button className="btn-ghost !px-2 !py-1" onClick={() => { setEditing(t); setFormOpen(true) }} aria-label={`Edit ${t.title}`}><Pencil className="h-4 w-4" /></button>
                  {show === 'active'
                    ? <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setActive(t, false)} title="Stop this task (history is kept)"><Pause className="h-4 w-4" /> Stop</button>
                    : <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => setActive(t, true)}><Play className="h-4 w-4" /> Resume</button>}
                  <button className="btn-ghost !px-2 !py-1 text-alert" onClick={() => setToDelete(t)} aria-label={`Delete ${t.title}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <TaskForm open={formOpen} onClose={() => setFormOpen(false)} task={editing} onSaved={load} />
      <ConfirmDialog open={Boolean(toDelete)} title="Delete this task for good?" busy={busy} onConfirm={remove} onCancel={() => setToDelete(null)}
        message={<p><b>{toDelete?.title}</b> and <b>its whole history</b> (every completed day) will be permanently removed. To keep the history, use <b>Stop</b> instead.</p>} />
    </div>
  )
}

// ------------------------------------------------------------------ completed archive

export function ArchiveTab() {
  const today = manilaToday()
  const [date, setDate] = useState(today)
  const [rows, setRows] = useState<Occurrence[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const from30 = addDays(today, -29)

  const load = useCallback(async () => {
    const [day, recent] = await Promise.all([
      supabase.from('task_occurrences').select(OCC_SELECT).eq('status', 'completed').eq('completed_on', date).order('completed_at'),
      supabase.from('task_occurrences').select('completed_on').eq('status', 'completed').gte('completed_on', from30),
    ])
    if (day.error || recent.error) { setError(friendly(day.error ?? recent.error)); return }
    setError(null)
    setRows(day.data as Occurrence[])
    const c: Record<string, number> = {}
    for (const r of recent.data as { completed_on: string }[]) c[r.completed_on] = (c[r.completed_on] ?? 0) + 1
    setCounts(c)
  }, [date, from30])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const days = Array.from({ length: 30 }, (_, i) => addDays(from30, i))
  const max = Math.max(1, ...Object.values(counts))

  async function exportReport() {
    const { data, error } = await supabase.from('task_occurrences').select(OCC_SELECT).in('status', ['completed', 'missed', 'cancelled'])
      .gte('original_due_date', addDays(today, -89)).order('original_due_date')
    if (error) return setError(friendly(error))
    const rowsOut = (data as Occurrence[]).map((o) => [
      o.personal_tasks.title, categoryOf(o.personal_tasks.category).label, o.status, o.original_due_date, o.completed_on ?? '',
      o.carryover_count, o.personal_tasks.recurrence_type === 'none' ? 'one-off' : recurrenceLabel(o.personal_tasks),
    ])
    downloadCsv(`HWYL task completion ${addDays(today, -89)} to ${today}.csv`,
      toCsv(['Task', 'Category', 'Result', 'Original due date', 'Completed on', 'Times carried over', 'Repeats'], rowsOut))
  }

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg text-maroon">Tasks completed, last 30 days</h3>
            <p className="text-xs text-sepia">Click a day to see what you finished.</p>
          </div>
          <button className="btn-ghost border border-latte" onClick={exportReport}><Download className="h-4 w-4" /> Completion report (90 days)</button>
        </div>
        <div className="mt-3 flex h-24 items-end gap-[3px]" role="list" aria-label="Completed tasks per day">
          {days.map((d) => (
            <button key={d} role="listitem" onClick={() => setDate(d)} title={`${shortDate(d)}: ${counts[d] ?? 0} done`}
              aria-label={`${shortDate(d)}: ${counts[d] ?? 0} done`}
              className={`flex-1 rounded-t-[4px] transition ${d === date ? 'bg-maroon' : 'bg-sage/70 hover:bg-sage'}`}
              style={{ height: `${Math.max(4, ((counts[d] ?? 0) / max) * 100)}%`, opacity: counts[d] ? 1 : 0.35 }} />
          ))}
        </div>
      </section>

      <div className="flex items-center gap-1">
        <button className="btn-ghost !px-2" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><ChevronLeft className="h-5 w-5" /></button>
        <input type="date" className="input !w-auto font-bold" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Day" />
        <button className="btn-ghost !px-2" onClick={() => setDate(addDays(date, 1))} disabled={date >= today} aria-label="Next day"><ChevronRight className="h-5 w-5" /></button>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && rows.length === 0 && <EmptyState title={`Nothing completed on ${shortDate(date)}`} />}
      {rows && rows.length > 0 && (
        <ul className="card divide-y divide-latte">
          {rows.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={async (x, a) => { await setOccurrenceStatus(x.id, a) }} />)}
        </ul>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ overdue & carried over

export function OverdueTab() {
  const today = manilaToday()
  const [open, setOpen] = useState<Occurrence[] | null>(null)
  const [missed, setMissed] = useState<Occurrence[]>([])
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('task_occurrences').select(OCC_SELECT).eq('status', 'pending').lte('active_date', today).or(`carryover_count.gt.0,original_due_date.lt.${today}`).order('original_due_date'),
      supabase.from('task_occurrences').select(OCC_SELECT).eq('status', 'missed').gte('original_due_date', addDays(today, -30)).order('original_due_date', { ascending: false }),
    ])
    if (a.error || b.error) { setError(friendly(a.error ?? b.error)); return }
    setError(null); setOpen(a.data as Occurrence[]); setMissed(b.data as Occurrence[])
  }, [today])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const act = async (o: Occurrence, a: 'complete' | 'reopen' | 'dismiss') => {
    try { await setOccurrenceStatus(o.id, a) } catch (err) { setError(friendly(err)) }
  }

  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} onRetry={load} />}
      {!open && !error && <LoadingState />}
      {open && (
        <section className="card">
          <div className="border-b border-latte px-4 py-2">
            <h3 className="font-display text-lg text-caramel">Overdue & carried over ({open.length})</h3>
            <p className="text-xs text-sepia">Oldest first. Each keeps its original due date, so you can see how long it has waited.</p>
          </div>
          {open.length === 0
            ? <p className="px-4 py-4 text-sm text-leaf">Nothing overdue. You’re all caught up. 🎉</p>
            : <ul className="divide-y divide-latte">{open.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={act} />)}</ul>}
        </section>
      )}
      <section className="card">
        <div className="border-b border-latte px-4 py-2">
          <h3 className="font-display text-lg text-sepia">Missed in the last 30 days ({missed.length})</h3>
          <p className="text-xs text-sepia">Repeating tasks that weren’t done on their day. <b>Restore</b> puts one back on today’s list.</p>
        </div>
        {missed.length === 0
          ? <p className="px-4 py-4 text-sm text-sepia">No missed tasks.</p>
          : <ul className="divide-y divide-latte">{missed.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={act} showDates />)}</ul>}
      </section>
    </div>
  )
}
