import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Sunrise } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { ErrorState, LoadingState } from '../components/States'
import TaskRow from './TaskRow'
import TaskForm from './TaskForm'
import HabitStrip from './HabitStrip'
import UpcomingReminders from './UpcomingReminders'
import { OCC_SELECT, PRIORITY_RANK, addDays, friendly, runMyRollover, setOccurrenceStatus, shortDate, type Occurrence, type PersonalTask } from './data'

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', hour12: false }).format(new Date())) % 24
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function TodayTab({ name }: { name: string }) {
  const { user } = useAuth()
  const today = manilaToday()
  const [open, setOpen] = useState<Occurrence[] | null>(null)
  const [doneToday, setDoneToday] = useState<Occurrence[]>([])
  const [error, setError] = useState<string | null>(null)
  const [quick, setQuick] = useState('')
  const [editing, setEditing] = useState<Partial<PersonalTask> | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [rolling, setRolling] = useState(false)

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('task_occurrences').select(OCC_SELECT).eq('status', 'pending').lte('active_date', addDays(today, 7)).order('active_date'),
      supabase.from('task_occurrences').select(OCC_SELECT).eq('status', 'completed').eq('completed_on', today).order('completed_at', { ascending: false }),
    ])
    if (a.error || b.error) { setError(friendly(a.error ?? b.error)); return }
    setError(null)
    setOpen(a.data as Occurrence[])
    setDoneToday(b.data as Occurrence[])
  }, [today])

  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const sortByPriority = (l: Occurrence[]) => [...l].sort((x, y) => PRIORITY_RANK[x.personal_tasks.priority] - PRIORITY_RANK[y.personal_tasks.priority] || x.personal_tasks.title.localeCompare(y.personal_tasks.title))
  const groups = useMemo(() => {
    const list = open ?? []
    return {
      carried: sortByPriority(list.filter((o) => o.active_date <= today && (o.carryover_count > 0 || o.original_due_date < today))),
      todayList: sortByPriority(list.filter((o) => o.active_date <= today && o.carryover_count === 0 && o.original_due_date >= today)),
      upcoming: list.filter((o) => o.active_date > today),
    }
  }, [open, today])

  const total = groups.carried.length + groups.todayList.length + doneToday.length
  const pct = total ? Math.round((doneToday.length / total) * 100) : 0

  async function onAction(o: Occurrence, a: 'complete' | 'reopen' | 'dismiss') {
    try {
      await setOccurrenceStatus(o.id, a)
      if (a === 'dismiss') setToast({ text: `Dismissed “${o.personal_tasks.title}”. It stays in your history.`, undo: async () => { await setOccurrenceStatus(o.id, 'reopen'); setToast(null) } })
      if (a === 'complete') setToast({ text: `Nice! “${o.personal_tasks.title}” is done.`, undo: async () => { await setOccurrenceStatus(o.id, 'reopen'); setToast(null) } })
    } catch (err) {
      setError(friendly(err))
    }
  }

  async function quickAdd(e: FormEvent) {
    e.preventDefault()
    const title = quick.trim()
    if (!title) return
    setQuick('')
    const { error } = await supabase.from('personal_tasks').insert({ user_id: user!.id, title, due_date: today, category: 'personal', priority: 'medium' })
    if (error) setError(friendly(error))
    else emitDataChanged()
  }

  async function rollNow() {
    setRolling(true)
    try {
      const r = await runMyRollover()
      setToast({ text: r ? `Carryover done: ${r.carried} carried, ${r.missed} marked missed, ${r.generated} new.` : 'Carryover done.' })
    } catch (err) {
      setError(friendly(err))
    } finally {
      setRolling(false)
    }
  }

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  const editOcc = (o: Occurrence) => { setEditing(o.personal_tasks); setFormOpen(true) }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 bg-gradient-to-r from-cream to-latte/60 p-4 md:gap-4 md:p-5">
            <Sunrise className="hidden h-9 w-9 text-caramel sm:block" />
            <div className="flex-1">
              <p className="font-display text-xl text-espresso md:text-2xl">{greeting()}, {name}!</p>
              <p className="text-sm text-sepia">{shortDate(today)} · {total ? `${doneToday.length} of ${total} done today` : 'Nothing planned yet today'}</p>
            </div>
            <button className="btn-primary" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus className="h-4 w-4" /> New task</button>
          </div>
          <div className="h-2 bg-latte/60" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Today’s progress">
            <div className="h-full bg-leaf transition-all" style={{ width: `${pct}%` }} />
          </div>
          <form onSubmit={quickAdd} className="flex gap-2 p-3">
            <input className="input" value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Quick add a task for today, then press Enter…" aria-label="Quick add a task for today" />
            <button className="btn-ghost border border-latte" type="submit" disabled={!quick.trim()}>Add</button>
          </form>
        </section>

        {error && <ErrorState message={error} onRetry={load} />}
        {!open && !error && <LoadingState label="Mika is checking your list…" />}

        {open && (
          <>
            {groups.carried.length > 0 && (
              <section className="card">
                <h3 className="border-b border-latte px-4 py-2 font-display text-lg text-caramel">Carried over ({groups.carried.length})</h3>
                <ul className="divide-y divide-latte">{groups.carried.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={onAction} onEdit={editOcc} />)}</ul>
              </section>
            )}
            <section className="card">
              <h3 className="border-b border-latte px-4 py-2 font-display text-lg text-maroon">Today ({groups.todayList.length})</h3>
              {groups.todayList.length
                ? <ul className="divide-y divide-latte">{groups.todayList.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={onAction} onEdit={editOcc} />)}</ul>
                : <p className="px-4 py-4 text-sm text-sepia">{doneToday.length ? 'All of today’s tasks are done. 🎉' : 'No tasks for today yet. Add one above.'}</p>}
            </section>
            {doneToday.length > 0 && (
              <section className="card">
                <h3 className="border-b border-latte px-4 py-2 font-display text-lg text-leaf">Done today ({doneToday.length})</h3>
                <ul className="divide-y divide-latte">{doneToday.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={onAction} />)}</ul>
              </section>
            )}
            {groups.upcoming.length > 0 && (
              <section className="card">
                <h3 className="border-b border-latte px-4 py-2 font-display text-lg text-sepia">Coming up this week</h3>
                <ul className="divide-y divide-latte">{groups.upcoming.map((o) => <TaskRow key={o.id} occ={o} today={today} onAction={onAction} onEdit={editOcc} showDates />)}</ul>
              </section>
            )}
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-sepia">
          <span>Unfinished tasks move to the next day automatically just after midnight (Manila time).</span>
          <button className="flex items-center gap-1 font-bold text-roast underline-offset-2 hover:underline" onClick={rollNow} disabled={rolling}>
            <RefreshCw className={`h-3.5 w-3.5 ${rolling ? 'animate-spin' : ''}`} /> Run carryover now
          </button>
        </div>
      </div>

      <aside className="space-y-4">
        <HabitStrip />
        <UpcomingReminders />
      </aside>

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-espresso px-4 py-3 text-sm text-cream shadow-[var(--shadow-pop)]" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button className="font-bold text-amber hover:underline" onClick={toast.undo}>Undo</button>}
        </div>
      )}

      <TaskForm open={formOpen} onClose={() => setFormOpen(false)} task={editing} onSaved={load} />
    </div>
  )
}
