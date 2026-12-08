import { useEffect, useState, type FormEvent } from 'react'
import { Flame, Pencil, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { emitDataChanged } from '../lib/events'
import { ConfirmDialog, Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/States'
import { WEEKDAYS, addDays, friendly, shortDate } from './data'
import { scheduledOn, streak, useHabits, weekStart, type Habit } from './habits'

const ICONS = ['💪', '📖', '🙏', '💊', '🏃', '💧', '🧘', '👨‍👩‍👧', '🥗', '😴', '✍️', '☕']

function HabitForm({ open, habit, onClose }: { open: boolean; habit: Partial<Habit> | null; onClose: () => void }) {
  const { user } = useAuth()
  const [h, setH] = useState<Partial<Habit>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { if (open) { setH(habit ?? { frequency: 'daily', target_per_period: 3, icon: '💪', is_active: true, days_of_week: null }); setError(null) } }, [open, habit])
  const set = <K extends keyof Habit>(k: K, v: Habit[K]) => setH((x) => ({ ...x, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!h.name?.trim()) return setError('Please name the habit.')
    setBusy(true); setError(null)
    const row = {
      name: h.name.trim(), description: h.description?.trim() || null, icon: h.icon || null, frequency: h.frequency,
      target_per_period: h.frequency === 'weekly' ? Math.max(1, Number(h.target_per_period) || 1) : 1,
      days_of_week: h.frequency === 'daily' && h.days_of_week?.length && h.days_of_week.length < 7 ? h.days_of_week : null,
      is_active: h.is_active ?? true,
    }
    const { error } = h.id ? await supabase.from('habits').update(row).eq('id', h.id) : await supabase.from('habits').insert({ ...row, user_id: user!.id })
    setBusy(false)
    if (error) return setError(friendly(error))
    emitDataChanged(); onClose()
  }
  const chip = (a: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${a ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`
  const days = h.days_of_week ?? [0, 1, 2, 3, 4, 5, 6]
  return (
    <Modal open={open} onClose={onClose} title={h.id ? 'Edit habit' : 'New habit'}>
      <form onSubmit={submit} className="space-y-4">
        <div><label className="label" htmlFor="h-name">Habit *</label><input id="h-name" className="input" value={h.name ?? ''} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Read for 20 minutes" autoFocus /></div>
        <div><div className="label">Icon</div><div className="flex flex-wrap gap-1">{ICONS.map((i) => <button type="button" key={i} onClick={() => set('icon', i)} className={`h-9 w-9 rounded-xl border text-lg ${h.icon === i ? 'border-maroon bg-latte' : 'border-latte bg-white'}`}>{i}</button>)}</div></div>
        <div>
          <div className="label">How often</div>
          <div className="flex gap-1.5"><button type="button" className={chip(h.frequency === 'daily')} onClick={() => set('frequency', 'daily')}>Daily</button><button type="button" className={chip(h.frequency === 'weekly')} onClick={() => set('frequency', 'weekly')}>A few times a week</button></div>
          {h.frequency === 'daily' && (
            <div className="mt-2"><div className="text-xs text-sepia">On these days (untick rest days)</div>
              <div className="mt-1 flex flex-wrap gap-1.5">{WEEKDAYS.map((d, i) => <button type="button" key={d} className={chip(days.includes(i))} onClick={() => set('days_of_week', days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d}</button>)}</div>
            </div>
          )}
          {h.frequency === 'weekly' && (
            <div className="mt-2 flex items-center gap-2 text-sm"><input type="number" min={1} max={7} className="input !w-20" value={h.target_per_period ?? 3} onChange={(e) => set('target_per_period', Number(e.target.value))} aria-label="Times per week" /> times per week</div>
          )}
        </div>
        <div><label className="label" htmlFor="h-desc">Notes</label><textarea id="h-desc" className="input" rows={2} value={h.description ?? ''} onChange={(e) => set('description', e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-maroon" checked={h.is_active ?? true} onChange={(e) => set('is_active', e.target.checked)} /> Active</label>
        {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-latte pt-3"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save habit</button></div>
      </form>
    </Modal>
  )
}

export default function HabitsTab() {
  const { user } = useAuth()
  const { habits, logsFor, toggle, today, error, reload } = useHabits(400)
  const [editing, setEditing] = useState<Partial<Habit> | null>(null)
  const [open, setOpen] = useState(false)
  const [toDelete, setToDelete] = useState<Habit | null>(null)
  const start = addDays(weekStart(today), -28) // 5 weeks, Monday-aligned
  const cells = Array.from({ length: 35 }, (_, i) => addDays(start, i))

  async function remove() {
    if (!toDelete) return
    const { error } = await supabase.from('habits').delete().eq('id', toDelete.id)
    setToDelete(null)
    if (!error) emitDataChanged()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-sepia">Tick a habit each day you do it. Click any square in the last 5 weeks to fill in a day you forgot.</p>
        <button className="btn-primary" onClick={() => { setEditing(null); setOpen(true) }}><Plus className="h-4 w-4" /> New habit</button>
      </div>
      {error && <ErrorState message={error} onRetry={reload} />}
      {!habits && !error && <LoadingState />}
      {habits && habits.length === 0 && <EmptyState title="No habits yet"><p>Exercise, Bible reading, supplements, water: small things done often.</p></EmptyState>}
      <div className="grid gap-3 md:grid-cols-2">
        {(habits ?? []).map((h) => {
          const logs = logsFor(h.id)
          const s = streak(h, logs, today)
          const scheduled30 = Array.from({ length: 30 }, (_, i) => addDays(today, -i)).filter((d) => d >= h.start_date && scheduledOn(h, d))
          const rate = h.frequency === 'daily' && scheduled30.length ? Math.round((scheduled30.filter((d) => logs.has(d)).length / scheduled30.length) * 100) : null
          return (
            <section key={h.id} className={`card p-4 ${h.is_active ? '' : 'opacity-60'}`}>
              <div className="flex items-start gap-2">
                <span className="text-2xl">{h.icon || '•'}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-espresso">{h.name}{!h.is_active && <span className="ml-2 text-xs text-sepia">(paused)</span>}</div>
                  <div className="text-xs text-sepia">
                    {h.frequency === 'weekly' ? `${h.target_per_period}× a week` : h.days_of_week?.length ? h.days_of_week.slice().sort().map((d) => WEEKDAYS[d]).join(', ') : 'Every day'}
                    {rate !== null && ` · ${rate}% of the last 30 days`}
                  </div>
                </div>
                <span className="flex items-center gap-1 text-sm font-bold text-caramel" title="Current streak"><Flame className="h-4 w-4" />{s}{h.frequency === 'weekly' ? 'w' : 'd'}</span>
                <button className="btn-ghost !px-1.5 !py-1" onClick={() => { setEditing(h); setOpen(true) }} aria-label={`Edit ${h.name}`}><Pencil className="h-4 w-4" /></button>
                <button className="btn-ghost !px-1.5 !py-1 text-alert" onClick={() => setToDelete(h)} aria-label={`Delete ${h.name}`}><Trash2 className="h-4 w-4" /></button>
              </div>
              <div className="mt-3 grid max-w-[300px] grid-cols-7 gap-1" role="grid" aria-label={`${h.name}, last 5 weeks`}>
                {WEEKDAYS.slice(1).concat(WEEKDAYS[0]).map((d) => <div key={d} className="text-center text-[10px] font-bold text-sepia">{d[0]}</div>)}
                {cells.map((d) => {
                  const future = d > today
                  const done = logs.has(d)
                  const off = !scheduledOn(h, d) || d < h.start_date
                  return (
                    <button key={d} disabled={future} onClick={() => toggle(h, d, user!.id)} title={`${shortDate(d)}${done ? ': done' : ''}`}
                      aria-label={`${shortDate(d)}: ${done ? 'done' : 'not done'}`} aria-pressed={done}
                      className={`aspect-square rounded-md text-[10px] transition ${future ? 'bg-transparent' : done ? 'bg-leaf text-white' : off ? 'bg-cream' : 'bg-latte/70 hover:bg-amber/40'} ${d === today ? 'ring-2 ring-maroon ring-offset-1' : ''}`}>
                      {Number(d.slice(8))}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
      <HabitForm open={open} habit={editing} onClose={() => setOpen(false)} />
      <ConfirmDialog open={Boolean(toDelete)} title="Delete habit?" onConfirm={remove} onCancel={() => setToDelete(null)}
        message={<p><b>{toDelete?.name}</b> and all its check-ins will be removed. To keep the history, edit it and untick <b>Active</b> instead.</p>} />
    </div>
  )
}
