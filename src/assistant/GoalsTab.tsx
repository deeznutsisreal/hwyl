import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Check, Pencil, Plus, Target, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { ConfirmDialog, Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/States'
import { daysBetween, friendly, shortDate } from './data'

export const GOAL_CATEGORIES: { value: string; label: string; emoji: string }[] = [
  { value: 'health_fitness', label: 'Health & fitness', emoji: '💪' },
  { value: 'family', label: 'Family', emoji: '👨‍👩‍👧' },
  { value: 'financial', label: 'Financial', emoji: '💰' },
  { value: 'business', label: 'Business', emoji: '☕' },
  { value: 'career', label: 'Career', emoji: '🎯' },
  { value: 'personal_development', label: 'Personal development', emoji: '🌱' },
  { value: 'spiritual_growth', label: 'Spiritual growth', emoji: '🙏' },
  { value: 'travel_experiences', label: 'Travel & experiences', emoji: '✈️' },
  { value: 'other', label: 'Other', emoji: '⭐' },
]
const goalCat = (v: string) => GOAL_CATEGORIES.find((c) => c.value === v) ?? GOAL_CATEGORIES[8]
const STATUSES = [
  { value: 'not_started', label: 'Not started' }, { value: 'in_progress', label: 'In progress' }, { value: 'on_hold', label: 'On hold' },
  { value: 'completed', label: 'Completed' }, { value: 'abandoned', label: 'Abandoned' },
]

interface Goal {
  id: string; title: string; description: string | null; category: string; start_date: string | null; target_date: string | null
  progress_mode: 'milestones' | 'value' | 'manual'; target_value: number | null; current_value: number; unit: string | null
  manual_progress: number | null; status: string; notes: string | null; completed_at: string | null
  milestones_total: number; milestones_completed: number; progress_percent: number | null
}
interface Milestone { id: string; title: string; target_date: string | null; is_completed: boolean; completed_at: string | null; sort_order: number }
interface Entry { id: string; entry_date: string; value: number; note: string | null }

const fmtNum = (n: number, unit?: string | null) => (unit === '₱' ? `₱${n.toLocaleString('en-PH')}` : `${n.toLocaleString('en-PH')}${unit ? ' ' + unit : ''}`)

function ProgressBar({ pct }: { pct: number | null }) {
  return (
    <div>
      <div className="h-2.5 overflow-hidden rounded-full bg-latte/70">
        <div className="h-full rounded-full bg-leaf transition-all" style={{ width: `${pct ?? 0}%` }} />
      </div>
      <div className="mt-1 text-xs font-bold text-espresso/80">{pct === null ? 'Not enough data yet' : `${pct}%`}</div>
    </div>
  )
}

// ------------------------------------------------------------------ goal form

function GoalForm({ open, goal, onClose, onSaved }: { open: boolean; goal: Partial<Goal> | null; onClose: () => void; onSaved: () => void }) {
  const { user } = useAuth()
  const [g, setG] = useState<Partial<Goal>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) { setG(goal ?? { category: 'personal_development', progress_mode: 'milestones', status: 'in_progress', start_date: manilaToday(), current_value: 0 }); setError(null) }
  }, [open, goal])
  const set = <K extends keyof Goal>(k: K, v: Goal[K]) => setG((x) => ({ ...x, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!g.title?.trim()) return setError('Please give the goal a title.')
    if (g.progress_mode === 'value' && !(Number(g.target_value) > 0)) return setError('Enter a target amount above 0.')
    if (g.target_date && g.start_date && g.target_date < g.start_date) return setError('Target date is before the start date.')
    setBusy(true); setError(null)
    const row = {
      title: g.title.trim(), description: g.description?.trim() || null, category: g.category, start_date: g.start_date || null, target_date: g.target_date || null,
      progress_mode: g.progress_mode, target_value: g.progress_mode === 'value' ? Number(g.target_value) : null, unit: g.unit?.trim() || null,
      current_value: Number(g.current_value) || 0, manual_progress: g.progress_mode === 'manual' ? Math.min(100, Math.max(0, Number(g.manual_progress) || 0)) : null,
      status: g.status, notes: g.notes?.trim() || null,
      completed_at: g.status === 'completed' ? g.completed_at ?? new Date().toISOString() : null,
    }
    const { error } = g.id ? await supabase.from('personal_goals').update(row).eq('id', g.id) : await supabase.from('personal_goals').insert({ ...row, user_id: user!.id })
    setBusy(false)
    if (error) return setError(friendly(error))
    emitDataChanged(); onSaved(); onClose()
  }

  const chip = (a: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${a ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`
  return (
    <Modal open={open} onClose={onClose} title={g.id ? 'Edit goal' : 'New life goal'}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label" htmlFor="g-title">Goal *</label><input id="g-title" className="input" value={g.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Build a ₱100,000 emergency fund" autoFocus /></div>
        <div className="sm:col-span-2"><div className="label">Category</div><div className="flex flex-wrap gap-1.5">{GOAL_CATEGORIES.map((c) => <button type="button" key={c.value} className={chip(g.category === c.value)} onClick={() => set('category', c.value)}>{c.emoji} {c.label}</button>)}</div></div>
        <div><label className="label" htmlFor="g-start">Start date</label><input id="g-start" type="date" className="input" value={g.start_date ?? ''} onChange={(e) => set('start_date', e.target.value)} /></div>
        <div><label className="label" htmlFor="g-target">Target date</label><input id="g-target" type="date" className="input" value={g.target_date ?? ''} onChange={(e) => set('target_date', e.target.value)} /></div>
        <div className="sm:col-span-2 rounded-2xl border border-latte bg-cream/40 p-3">
          <div className="label">How is progress measured?</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(g.progress_mode === 'milestones')} onClick={() => set('progress_mode', 'milestones')}>Milestones checked off</button>
            <button type="button" className={chip(g.progress_mode === 'value')} onClick={() => set('progress_mode', 'value')}>A number (₱, km, books…)</button>
            <button type="button" className={chip(g.progress_mode === 'manual')} onClick={() => set('progress_mode', 'manual')}>I’ll set the % myself</button>
          </div>
          {g.progress_mode === 'value' && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div><label className="label" htmlFor="g-tv">Target</label><input id="g-tv" className="input" inputMode="decimal" value={g.target_value ?? ''} onChange={(e) => set('target_value', e.target.value as unknown as number)} /></div>
              <div><label className="label" htmlFor="g-unit">Unit</label><input id="g-unit" className="input" value={g.unit ?? ''} onChange={(e) => set('unit', e.target.value)} placeholder="₱, km, books" /></div>
              <div><label className="label" htmlFor="g-cv">Current</label><input id="g-cv" className="input" inputMode="decimal" value={g.current_value ?? 0} onChange={(e) => set('current_value', e.target.value as unknown as number)} /></div>
            </div>
          )}
          {g.progress_mode === 'manual' && (
            <div className="mt-3"><label className="label" htmlFor="g-mp">Progress: {Number(g.manual_progress ?? 0)}%</label><input id="g-mp" type="range" min={0} max={100} step={5} className="w-full accent-maroon" value={g.manual_progress ?? 0} onChange={(e) => set('manual_progress', Number(e.target.value))} /></div>
          )}
          {g.progress_mode === 'milestones' && <p className="mt-2 text-xs text-sepia">Add milestones after saving. Progress is the share checked off.</p>}
        </div>
        <div><label className="label" htmlFor="g-status">Status</label><select id="g-status" className="input" value={g.status} onChange={(e) => set('status', e.target.value)}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="g-desc">Why it matters / description</label><textarea id="g-desc" className="input" rows={2} value={g.description ?? ''} onChange={(e) => set('description', e.target.value)} /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="g-notes">Notes</label><textarea id="g-notes" className="input" rows={2} value={g.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></div>
        {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert sm:col-span-2">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-latte pt-3 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save goal</button>
        </div>
      </form>
    </Modal>
  )
}

// ------------------------------------------------------------------ one goal's dashboard

function GoalDetail({ goal, onClose, onEdit, onDelete }: { goal: Goal; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const { user } = useAuth()
  const today = manilaToday()
  const [milestones, setMilestones] = useState<Milestone[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [newMs, setNewMs] = useState('')
  const [entryVal, setEntryVal] = useState('')
  const [entryNote, setEntryNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [m, e] = await Promise.all([
      supabase.from('goal_milestones').select('*').eq('goal_id', goal.id).order('sort_order').order('created_at'),
      supabase.from('goal_progress_entries').select('*').eq('goal_id', goal.id).order('entry_date'),
    ])
    if (m.error || e.error) return setError(friendly(m.error ?? e.error))
    setMilestones(m.data as Milestone[]); setEntries((e.data as Entry[]).map((x) => ({ ...x, value: Number(x.value) })))
  }, [goal.id])
  useEffect(() => { load() }, [load])

  async function addMilestone(e: FormEvent) {
    e.preventDefault()
    if (!newMs.trim()) return
    const { error } = await supabase.from('goal_milestones').insert({ goal_id: goal.id, user_id: user!.id, title: newMs.trim(), sort_order: (milestones.length + 1) * 10 })
    if (error) return setError(friendly(error))
    setNewMs(''); await load(); emitDataChanged()
  }
  async function toggleMs(m: Milestone) {
    const { error } = await supabase.from('goal_milestones').update({ is_completed: !m.is_completed, completed_at: m.is_completed ? null : new Date().toISOString() }).eq('id', m.id)
    if (error) return setError(friendly(error))
    await load(); emitDataChanged()
  }
  async function deleteMs(m: Milestone) {
    const { error } = await supabase.from('goal_milestones').delete().eq('id', m.id)
    if (error) return setError(friendly(error))
    await load(); emitDataChanged()
  }
  async function addEntry(e: FormEvent) {
    e.preventDefault()
    const v = Number(entryVal.replace(/[,₱\s]/g, ''))
    if (!Number.isFinite(v)) return setError('Enter a number.')
    const { error } = await supabase.from('goal_progress_entries').insert({ goal_id: goal.id, user_id: user!.id, entry_date: today, value: v, note: entryNote.trim() || null })
    if (error) return setError(friendly(error))
    const { error: e2 } = await supabase.from('personal_goals').update({ current_value: v }).eq('id', goal.id)
    if (e2) return setError(friendly(e2))
    setEntryVal(''); setEntryNote(''); await load(); emitDataChanged()
  }

  const cat = goalCat(goal.category)
  const daysLeft = goal.target_date ? daysBetween(today, goal.target_date) : null
  return (
    <Modal open onClose={onClose} title={`${cat.emoji} ${goal.title}`} wide>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-[220px] flex-1">
            <ProgressBar pct={goal.progress_percent} />
            <p className="mt-2 text-sm text-sepia">
              {cat.label} · {STATUSES.find((s) => s.value === goal.status)?.label}
              {goal.start_date && ` · started ${shortDate(goal.start_date)}`}
              {goal.target_date && ` · target ${shortDate(goal.target_date)}`}
              {daysLeft !== null && goal.status !== 'completed' && (daysLeft >= 0 ? ` (${daysLeft} days left)` : ` (${-daysLeft} days past target)`)}
            </p>
            {goal.progress_mode === 'value' && goal.target_value && <p className="mt-1 font-bold text-espresso">{fmtNum(goal.current_value, goal.unit)} of {fmtNum(goal.target_value, goal.unit)}</p>}
            {goal.description && <p className="mt-2 text-sm text-espresso/80">{goal.description}</p>}
          </div>
          <div className="flex gap-2">
            <button className="btn-ghost border border-latte" onClick={onEdit}><Pencil className="h-4 w-4" /> Edit</button>
            <button className="btn-ghost text-alert" onClick={onDelete}><Trash2 className="h-4 w-4" /> Delete</button>
          </div>
        </div>
        {error && <ErrorState message={error} />}

        <section>
          <h4 className="font-display text-lg text-maroon">Milestones {milestones.length > 0 && <span className="text-sm text-sepia">({milestones.filter((m) => m.is_completed).length}/{milestones.length})</span>}</h4>
          <ul className="mt-2 space-y-1">
            {milestones.map((m) => (
              <li key={m.id} className="group flex items-center gap-2">
                <button onClick={() => toggleMs(m)} className={`flex h-5 w-5 items-center justify-center rounded-md border-2 ${m.is_completed ? 'border-leaf bg-leaf text-white' : 'border-caramel'}`} aria-label={`${m.is_completed ? 'Uncheck' : 'Check'} ${m.title}`}>{m.is_completed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</button>
                <span className={`flex-1 text-sm ${m.is_completed ? 'text-sepia line-through' : ''}`}>{m.title}</span>
                {m.completed_at && <span className="text-xs text-sepia">{shortDate(m.completed_at.slice(0, 10))}</span>}
                <button onClick={() => deleteMs(m)} className="text-sepia opacity-0 hover:text-alert group-hover:opacity-100" aria-label={`Delete ${m.title}`}><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
          <form onSubmit={addMilestone} className="mt-2 flex gap-2">
            <input className="input" value={newMs} onChange={(e) => setNewMs(e.target.value)} placeholder="Add a milestone, e.g. Save the first ₱25,000" aria-label="New milestone" />
            <button className="btn-ghost border border-latte" disabled={!newMs.trim()}><Plus className="h-4 w-4" /> Add</button>
          </form>
        </section>

        <section>
          <h4 className="font-display text-lg text-maroon">Progress check-ins</h4>
          {entries.length >= 2 ? (
            <div className="mt-2 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={entries.map((x) => ({ date: shortDate(x.entry_date), value: x.value }))} margin={{ left: 0, right: 16, top: 8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eadfcc" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#7a5230' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#7a5230' }} axisLine={false} tickLine={false} width={60}
                    domain={[0, (max: number) => Math.max(max, goal.target_value ?? 0)]}
                    tickFormatter={(v: number) => { const top = Math.max(goal.target_value ?? 0, ...entries.map((x) => x.value)); const s = top >= 10000 ? `${+(v / 1000).toFixed(1)}K` : v.toLocaleString('en-PH'); return v === 0 ? (goal.unit === '₱' ? '₱0' : '0') : goal.unit === '₱' ? `₱${s}` : s }} />
                  <Tooltip formatter={(v: unknown) => [fmtNum(Number(v), goal.unit), 'Value']} />
                  {goal.target_value && <ReferenceLine y={goal.target_value} stroke="#4f6b3a" ifOverflow="extendDomain" label={{ value: 'Target', fontSize: 11, fill: '#4f6b3a', position: 'insideTopRight' }} />}
                  <Line type="monotone" dataKey="value" stroke="#a8414a" strokeWidth={2} dot={{ r: 4, fill: '#a8414a', stroke: '#fff', strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="mt-1 text-sm text-sepia">{entries.length === 1 ? 'One check-in so far. Add another to see a trend.' : 'No check-ins yet.'}</p>}
          {entries.length > 0 && (
            <ul className="mt-2 max-h-32 overflow-auto text-xs text-sepia">
              {[...entries].reverse().map((x) => <li key={x.id}>{shortDate(x.entry_date)}: <b className="text-espresso">{fmtNum(x.value, goal.unit)}</b>{x.note ? ` · ${x.note}` : ''}</li>)}
            </ul>
          )}
          <form onSubmit={addEntry} className="mt-2 flex flex-wrap gap-2">
            <input className="input !w-40" inputMode="decimal" value={entryVal} onChange={(e) => setEntryVal(e.target.value)} placeholder={goal.progress_mode === 'value' ? `Now at… (${goal.unit ?? 'value'})` : 'Value (optional)'} aria-label="Check-in value" />
            <input className="input min-w-[160px] flex-1" value={entryNote} onChange={(e) => setEntryNote(e.target.value)} placeholder="Note (optional)" aria-label="Check-in note" />
            <button className="btn-primary" disabled={!entryVal.trim()}>Log check-in</button>
          </form>
          {goal.progress_mode === 'value' && <p className="mt-1 text-xs text-sepia">Logging a check-in also updates the goal’s current amount.</p>}
        </section>
        {goal.notes && <section><h4 className="font-display text-lg text-maroon">Notes</h4><p className="whitespace-pre-wrap text-sm text-espresso/80">{goal.notes}</p></section>}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ overview

export default function GoalsTab() {
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [formGoal, setFormGoal] = useState<Partial<Goal> | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [viewing, setViewing] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<Goal | null>(null)
  const [showDone, setShowDone] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('personal_goal_progress').select('*').order('target_date', { nullsFirst: false })
    if (error) return setError(friendly(error))
    setError(null)
    setGoals((data as Goal[]).map((g) => ({ ...g, current_value: Number(g.current_value), target_value: g.target_value === null ? null : Number(g.target_value), progress_percent: g.progress_percent === null ? null : Math.round(Number(g.progress_percent)) })))
  }, [])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const stats = useMemo(() => {
    const list = goals ?? []
    const active = list.filter((g) => g.status === 'in_progress' || g.status === 'not_started' || g.status === 'on_hold')
    const measured = active.filter((g) => g.progress_percent !== null)
    return {
      active: active.length,
      done: list.filter((g) => g.status === 'completed').length,
      avg: measured.length ? Math.round(measured.reduce((s, g) => s + (g.progress_percent ?? 0), 0) / measured.length) : null,
    }
  }, [goals])

  const visible = (goals ?? []).filter((g) => showDone || (g.status !== 'completed' && g.status !== 'abandoned'))
  const viewingGoal = goals?.find((g) => g.id === viewing) ?? null

  async function remove() {
    if (!toDelete) return
    const { error } = await supabase.from('personal_goals').delete().eq('id', toDelete.id)
    setToDelete(null); setViewing(null)
    if (error) setError(friendly(error)); else emitDataChanged()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="card min-w-[140px] flex-1 p-4"><div className="text-xs font-bold uppercase tracking-wide text-sepia">Active goals</div><div className="mt-1 font-display text-2xl">{goals ? stats.active : '…'}</div></div>
        <div className="card min-w-[140px] flex-1 p-4"><div className="text-xs font-bold uppercase tracking-wide text-sepia">Average progress</div><div className="mt-1 font-display text-2xl">{stats.avg === null ? <span className="text-base text-sepia">Not enough data</span> : `${stats.avg}%`}</div></div>
        <div className="card min-w-[140px] flex-1 p-4"><div className="text-xs font-bold uppercase tracking-wide text-sepia">Completed</div><div className="mt-1 font-display text-2xl text-leaf">{goals ? stats.done : '…'}</div></div>
        <div className="flex flex-col justify-center gap-2">
          <button className="btn-primary" onClick={() => { setFormGoal(null); setFormOpen(true) }}><Plus className="h-4 w-4" /> New goal</button>
          <label className="flex items-center gap-2 text-xs font-bold text-sepia"><input type="checkbox" className="accent-maroon" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show finished</label>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!goals && !error && <LoadingState />}
      {goals && visible.length === 0 && <EmptyState title="No goals yet"><p>Health, family, money, the café, faith, travel: add the big things you’re working toward.</p></EmptyState>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((g) => {
          const cat = goalCat(g.category)
          const left = g.target_date ? daysBetween(manilaToday(), g.target_date) : null
          return (
            <button key={g.id} onClick={() => setViewing(g.id)} className="card flex flex-col gap-2 p-4 text-left transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)]">
              <div className="flex items-start gap-2">
                <span className="text-xl">{cat.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-espresso">{g.title}</div>
                  <div className="text-xs text-sepia">{cat.label}{g.status !== 'in_progress' ? ` · ${STATUSES.find((s) => s.value === g.status)?.label}` : ''}</div>
                </div>
                <Target className="h-4 w-4 text-sepia" />
              </div>
              <ProgressBar pct={g.progress_percent} />
              <div className="text-xs text-sepia">
                {g.progress_mode === 'milestones' && `${g.milestones_completed}/${g.milestones_total} milestones`}
                {g.progress_mode === 'value' && g.target_value && `${fmtNum(g.current_value, g.unit)} of ${fmtNum(g.target_value, g.unit)}`}
                {g.progress_mode === 'manual' && 'Progress set by you'}
                {left !== null && g.status !== 'completed' && ` · ${left >= 0 ? `${left} days left` : `${-left} days past target`}`}
              </div>
            </button>
          )
        })}
      </div>

      {viewingGoal && <GoalDetail goal={viewingGoal} onClose={() => setViewing(null)} onEdit={() => { setFormGoal(viewingGoal); setFormOpen(true) }} onDelete={() => setToDelete(viewingGoal)} />}
      {/* rendered after the detail view so it opens on top of it */}
      <GoalForm open={formOpen} goal={formGoal} onClose={() => setFormOpen(false)} onSaved={load} />
      <ConfirmDialog open={Boolean(toDelete)} title="Delete this goal?" onConfirm={remove} onCancel={() => setToDelete(null)}
        message={<p><b>{toDelete?.title}</b>, its milestones and check-ins will be removed. To keep the record, set its status to Completed or Abandoned instead.</p>} />
    </div>
  )
}
