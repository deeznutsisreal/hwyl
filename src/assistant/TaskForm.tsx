import { useEffect, useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { Spinner } from '../components/States'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { emitDataChanged } from '../lib/events'
import { PRIORITIES, TASK_CATEGORIES, WEEKDAYS, friendly, type PersonalTask, type Priority, type RecurrenceType } from './data'

interface State {
  title: string
  description: string
  category: string
  priority: Priority
  recurrence_type: RecurrenceType
  due_date: string
  recurrence_days: number[]
  recurrence_day_of_month: number
  recurrence_interval: number
  recurrence_start: string
  recurrence_end: string
  carryover_behavior: '' | 'carry_over' | 'mark_missed'
}

function init(t: Partial<PersonalTask> | null): State {
  const today = manilaToday()
  const dow = new Date(today + 'T00:00:00Z').getUTCDay()
  return {
    title: t?.title ?? '',
    description: t?.description ?? '',
    category: t?.category ?? 'personal',
    priority: t?.priority ?? 'medium',
    recurrence_type: t?.recurrence_type ?? 'none',
    due_date: t?.due_date ?? today,
    recurrence_days: t?.recurrence_days ?? [dow],
    recurrence_day_of_month: t?.recurrence_day_of_month ?? Number(today.slice(8, 10)),
    recurrence_interval: t?.recurrence_interval ?? 2,
    recurrence_start: t?.recurrence_start ?? today,
    recurrence_end: t?.recurrence_end ?? '',
    carryover_behavior: t?.carryover_behavior ?? '',
  }
}

const REPEATS: { value: RecurrenceType; label: string }[] = [
  { value: 'none', label: 'Once' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Certain days' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'interval', label: 'Every few days' },
]

export default function TaskForm({ open, onClose, task, onSaved }: {
  open: boolean
  onClose: () => void
  task: Partial<PersonalTask> | null
  onSaved: () => void
}) {
  const { user } = useAuth()
  const editing = Boolean(task?.id)
  const [s, setS] = useState<State>(() => init(task))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setS(init(task)); setError(null) } }, [open, task])
  const set = <K extends keyof State>(k: K, v: State[K]) => setS((x) => ({ ...x, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!s.title.trim()) return setError('Please give the task a name.')
    if (s.recurrence_type === 'weekly' && s.recurrence_days.length === 0) return setError('Pick at least one day of the week.')
    if (s.recurrence_type !== 'none' && s.recurrence_end && s.recurrence_end < s.recurrence_start) return setError('The end date is before the start date.')
    setBusy(true); setError(null)
    const once = s.recurrence_type === 'none'
    const row = {
      title: s.title.trim(),
      description: s.description.trim() || null,
      category: s.category,
      priority: s.priority,
      recurrence_type: s.recurrence_type,
      due_date: once ? s.due_date : null,
      recurrence_days: s.recurrence_type === 'weekly' ? s.recurrence_days : null,
      recurrence_day_of_month: s.recurrence_type === 'monthly' ? s.recurrence_day_of_month : null,
      recurrence_interval: s.recurrence_type === 'interval' ? s.recurrence_interval : null,
      recurrence_start: once ? null : s.recurrence_start,
      recurrence_end: once ? null : s.recurrence_end || null,
      carryover_behavior: s.carryover_behavior || null,
    }
    const { error } = editing
      ? await supabase.from('personal_tasks').update(row).eq('id', task!.id!)
      : await supabase.from('personal_tasks').insert({ ...row, user_id: user!.id })
    setBusy(false)
    if (error) return setError(friendly(error))
    emitDataChanged()
    onSaved()
    onClose()
  }

  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${active ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={editing ? 'Edit task' : 'New task'}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="t-title">Task *</label>
          <input id="t-title" className="input" value={s.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Read the Bible, Take supplements" autoFocus />
        </div>
        <div>
          <div className="label">Category</div>
          <div className="flex flex-wrap gap-1.5">
            {TASK_CATEGORIES.map((c) => <button key={c.value} type="button" className={chip(s.category === c.value)} onClick={() => set('category', c.value)}>{c.emoji} {c.label}</button>)}
          </div>
        </div>
        <div>
          <div className="label">Priority</div>
          <div className="flex flex-wrap gap-1.5">
            {[...PRIORITIES].reverse().map((p) => <button key={p.value} type="button" className={chip(s.priority === p.value)} onClick={() => set('priority', p.value)}>{p.label}</button>)}
          </div>
        </div>

        <div className="rounded-2xl border border-latte bg-cream/40 p-3">
          <div className="label">Repeat</div>
          <div className="flex flex-wrap gap-1.5">
            {REPEATS.map((r) => <button key={r.value} type="button" className={chip(s.recurrence_type === r.value)} onClick={() => set('recurrence_type', r.value)}>{r.label}</button>)}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {s.recurrence_type === 'none' && (
              <div>
                <label className="label" htmlFor="t-due">Due date</label>
                <input id="t-due" type="date" className="input" value={s.due_date} onChange={(e) => set('due_date', e.target.value)} />
              </div>
            )}
            {s.recurrence_type === 'weekly' && (
              <div className="sm:col-span-2">
                <div className="label">On these days</div>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((d, i) => (
                    <button key={d} type="button" className={chip(s.recurrence_days.includes(i))}
                      onClick={() => set('recurrence_days', s.recurrence_days.includes(i) ? s.recurrence_days.filter((x) => x !== i) : [...s.recurrence_days, i])}>{d}</button>
                  ))}
                </div>
              </div>
            )}
            {s.recurrence_type === 'monthly' && (
              <div>
                <label className="label" htmlFor="t-dom">Day of the month</label>
                <input id="t-dom" type="number" min={1} max={31} className="input" value={s.recurrence_day_of_month} onChange={(e) => set('recurrence_day_of_month', Math.min(31, Math.max(1, Number(e.target.value) || 1)))} />
                <p className="mt-1 text-xs text-sepia">29–31 fall on the last day in shorter months.</p>
              </div>
            )}
            {s.recurrence_type === 'interval' && (
              <div>
                <label className="label" htmlFor="t-int">Every how many days?</label>
                <input id="t-int" type="number" min={1} max={365} className="input" value={s.recurrence_interval} onChange={(e) => set('recurrence_interval', Math.min(365, Math.max(1, Number(e.target.value) || 1)))} />
              </div>
            )}
            {s.recurrence_type !== 'none' && (
              <>
                <div>
                  <label className="label" htmlFor="t-start">Starting</label>
                  <input id="t-start" type="date" className="input" value={s.recurrence_start} onChange={(e) => set('recurrence_start', e.target.value)} />
                </div>
                <div>
                  <label className="label" htmlFor="t-end">Ending (optional)</label>
                  <input id="t-end" type="date" className="input" value={s.recurrence_end} onChange={(e) => set('recurrence_end', e.target.value)} />
                </div>
              </>
            )}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="t-carry">If it isn’t done by midnight</label>
          <select id="t-carry" className="input" value={s.carryover_behavior} onChange={(e) => set('carryover_behavior', e.target.value as State['carryover_behavior'])}>
            <option value="">Use my default ({s.recurrence_type === 'none' ? 'carry over to the next day' : 'mark as missed'})</option>
            <option value="carry_over">Carry it over to the next day</option>
            <option value="mark_missed">Mark it as missed</option>
          </select>
          {s.recurrence_type !== 'none' && <p className="mt-1 text-xs text-sepia">A repeating task never shows twice on the same day. If it’s already due today, yesterday’s copy is marked missed.</p>}
        </div>

        <div>
          <label className="label" htmlFor="t-desc">Notes</label>
          <textarea id="t-desc" className="input" rows={2} value={s.description} onChange={(e) => set('description', e.target.value)} />
        </div>

        {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-latte pt-3">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} {editing ? 'Save changes' : 'Add task'}</button>
        </div>
      </form>
    </Modal>
  )
}
