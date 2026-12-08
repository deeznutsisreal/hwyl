import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Bell, CalendarHeart, Pencil, Plus, Stethoscope, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { ConfirmDialog, Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/States'
import { WEEKDAYS, friendly } from './data'

interface Reminder {
  id: string; title: string; description: string | null; reminder_type: 'reminder' | 'important_date' | 'appointment'
  schedule_type: 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'; starts_at: string; days_of_week: number[] | null
  interval_days: number | null; ends_on: string | null; location: string | null; lead_minutes: number; is_active: boolean
  next_trigger_at: string | null; last_triggered_at: string | null
}

const TYPES = [
  { value: 'reminder', label: 'Reminder', icon: Bell },
  { value: 'important_date', label: 'Important date', icon: CalendarHeart },
  { value: 'appointment', label: 'Appointment', icon: Stethoscope },
] as const
const SCHEDULES = [
  { value: 'once', label: 'Once' }, { value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }, { value: 'custom', label: 'Every N days' },
] as const
const LEADS = [{ v: 0, l: 'At the time' }, { v: 10, l: '10 min before' }, { v: 30, l: '30 min before' }, { v: 60, l: '1 hour before' }, { v: 1440, l: '1 day before' }]

/** "YYYY-MM-DDTHH:mm" in Manila <-> ISO timestamp */
const toManilaInput = (iso: string) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso))
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '00'
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`
}
const fromManilaInput = (v: string) => `${v}:00+08:00`
const fmt = (iso: string) => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

function describe(r: Reminder) {
  const time = new Date(r.starts_at).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
  switch (r.schedule_type) {
    case 'once': return `Once · ${fmt(r.starts_at)}`
    case 'daily': return `Every day at ${time}`
    case 'weekly': return `Every ${(r.days_of_week ?? []).slice().sort().map((d) => WEEKDAYS[d]).join(', ')} at ${time}`
    case 'monthly': return `Monthly on day ${new Date(r.starts_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', day: 'numeric' })} at ${time}`
    case 'yearly': return `Every year on ${new Date(r.starts_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric' })}`
    case 'custom': return `Every ${r.interval_days} days at ${time}`
  }
}

function ReminderForm({ open, rem, onClose }: { open: boolean; rem: Partial<Reminder> | null; onClose: () => void }) {
  const { user } = useAuth()
  const [r, setR] = useState<Partial<Reminder> & { local?: string }>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const base = rem ?? { reminder_type: 'reminder', schedule_type: 'once', lead_minutes: 0, is_active: true, days_of_week: [1] }
    const start = rem?.starts_at ?? new Date(Date.now() + 3600_000).toISOString()
    setR({ ...base, local: rem?.starts_at ? toManilaInput(start) : toManilaInput(start).slice(0, 14) + '00' }); setError(null)
  }, [open, rem])
  const set = <K extends keyof (Reminder & { local: string })>(k: K, v: (Reminder & { local: string })[K]) => setR((x) => ({ ...x, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!r.title?.trim()) return setError('Please give the reminder a title.')
    if (!r.local) return setError('Please choose a date and time.')
    if (r.schedule_type === 'weekly' && !r.days_of_week?.length) return setError('Pick at least one day.')
    setBusy(true); setError(null)
    const row = {
      title: r.title.trim(), description: r.description?.trim() || null, reminder_type: r.reminder_type, schedule_type: r.schedule_type,
      starts_at: fromManilaInput(r.local), days_of_week: r.schedule_type === 'weekly' ? r.days_of_week : null,
      interval_days: r.schedule_type === 'custom' ? Math.max(1, Number(r.interval_days) || 1) : null,
      ends_on: r.schedule_type !== 'once' ? r.ends_on || null : null, location: r.location?.trim() || null,
      lead_minutes: r.lead_minutes ?? 0, is_active: r.is_active ?? true,
    }
    const { error } = r.id ? await supabase.from('reminders').update(row).eq('id', r.id) : await supabase.from('reminders').insert({ ...row, user_id: user!.id })
    setBusy(false)
    if (error) return setError(friendly(error))
    emitDataChanged(); onClose()
  }
  const chip = (a: boolean) => `rounded-full border px-3 py-1 text-xs font-bold ${a ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`
  return (
    <Modal open={open} onClose={onClose} title={r.id ? 'Edit reminder' : 'New reminder'}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><div className="label">Type</div><div className="flex flex-wrap gap-1.5">{TYPES.map((t) => <button type="button" key={t.value} className={chip(r.reminder_type === t.value)} onClick={() => set('reminder_type', t.value)}>{t.label}</button>)}</div></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="r-title">Title *</label><input id="r-title" className="input" value={r.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder={r.reminder_type === 'important_date' ? 'e.g. Mom’s birthday' : r.reminder_type === 'appointment' ? 'e.g. Dentist' : 'e.g. Take supplements'} autoFocus /></div>
        <div className="sm:col-span-2"><div className="label">Repeats</div><div className="flex flex-wrap gap-1.5">{SCHEDULES.map((s) => <button type="button" key={s.value} className={chip(r.schedule_type === s.value)} onClick={() => set('schedule_type', s.value)}>{s.label}</button>)}</div></div>
        <div><label className="label" htmlFor="r-when">{r.schedule_type === 'once' ? 'Date & time' : 'First date & time'} (Manila)</label><input id="r-when" type="datetime-local" className="input" value={r.local ?? ''} onChange={(e) => set('local', e.target.value)} /></div>
        <div><label className="label" htmlFor="r-lead">Notify me</label><select id="r-lead" className="input" value={r.lead_minutes ?? 0} onChange={(e) => set('lead_minutes', Number(e.target.value))}>{LEADS.map((l) => <option key={l.v} value={l.v}>{l.l}</option>)}</select></div>
        {r.schedule_type === 'weekly' && (
          <div className="sm:col-span-2"><div className="label">On</div><div className="flex flex-wrap gap-1.5">{WEEKDAYS.map((d, i) => {
            const on = (r.days_of_week ?? []).includes(i)
            return <button type="button" key={d} className={chip(on)} onClick={() => set('days_of_week', on ? (r.days_of_week ?? []).filter((x) => x !== i) : [...(r.days_of_week ?? []), i])}>{d}</button>
          })}</div></div>
        )}
        {r.schedule_type === 'custom' && <div><label className="label" htmlFor="r-int">Every how many days?</label><input id="r-int" type="number" min={1} max={365} className="input" value={r.interval_days ?? 7} onChange={(e) => set('interval_days', Number(e.target.value))} /></div>}
        {r.schedule_type !== 'once' && <div><label className="label" htmlFor="r-end">Stop after (optional)</label><input id="r-end" type="date" className="input" value={r.ends_on ?? ''} onChange={(e) => set('ends_on', e.target.value)} /></div>}
        {r.reminder_type === 'appointment' && <div className="sm:col-span-2"><label className="label" htmlFor="r-loc">Where</label><input id="r-loc" className="input" value={r.location ?? ''} onChange={(e) => set('location', e.target.value)} /></div>}
        <div className="sm:col-span-2"><label className="label" htmlFor="r-desc">Notes</label><textarea id="r-desc" className="input" rows={2} value={r.description ?? ''} onChange={(e) => set('description', e.target.value)} /></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="accent-maroon" checked={r.is_active ?? true} onChange={(e) => set('is_active', e.target.checked)} /> Active</label>
        {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert sm:col-span-2">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-latte pt-3 sm:col-span-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save</button></div>
      </form>
    </Modal>
  )
}

export default function RemindersTab() {
  const [rows, setRows] = useState<Reminder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Partial<Reminder> | null>(null)
  const [open, setOpen] = useState(false)
  const [toDelete, setToDelete] = useState<Reminder | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('reminders').select('*').order('next_trigger_at', { nullsFirst: false })
    if (error) return setError(friendly(error))
    setError(null); setRows(data as Reminder[])
  }, [])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  async function remove() {
    if (!toDelete) return
    const { error } = await supabase.from('reminders').delete().eq('id', toDelete.id)
    setToDelete(null)
    if (error) setError(friendly(error)); else emitDataChanged()
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-4 text-sm">
        <Bell className="h-6 w-6 text-maroon" />
        <p className="flex-1 text-espresso/80">
          Reminders appear in the <b>bell</b> at the top of HWYL. The server checks every 5 minutes, even when the site is closed.
          You can also allow <b>browser pop-ups</b> from the bell. They show while HWYL is open in a browser tab. HWYL doesn’t send phone push notifications.
        </p>
        <button className="btn-primary" onClick={() => { setEditing(null); setOpen(true) }}><Plus className="h-4 w-4" /> New reminder</button>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && rows.length === 0 && <EmptyState title="No reminders yet"><p>Add appointments, birthdays and anniversaries, or daily nudges like “Take supplements”.</p></EmptyState>}
      {rows && rows.length > 0 && (
        <ul className="card divide-y divide-latte">
          {rows.map((r) => {
            const T = TYPES.find((t) => t.value === r.reminder_type) ?? TYPES[0]
            const Icon = T.icon
            return (
              <li key={r.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${r.is_active ? '' : 'opacity-60'}`}>
                <Icon className="h-5 w-5 shrink-0 text-caramel" />
                <div className="min-w-[200px] flex-1">
                  <div className="font-bold text-espresso">{r.title}{!r.is_active && <span className="ml-2 text-xs text-sepia">(off)</span>}</div>
                  <div className="text-xs text-sepia">{T.label} · {describe(r)}{r.location ? ` · ${r.location}` : ''}</div>
                </div>
                <div className="text-right text-xs">
                  {r.next_trigger_at ? <><div className="text-sepia">Next</div><div className="font-bold text-espresso">{fmt(r.next_trigger_at)}</div></> : <div className="text-sepia">{r.last_triggered_at ? 'Finished' : 'Time has passed'}</div>}
                </div>
                <div className="flex gap-1">
                  <button className="btn-ghost !px-2 !py-1" onClick={() => { setEditing(r); setOpen(true) }} aria-label={`Edit ${r.title}`}><Pencil className="h-4 w-4" /></button>
                  <button className="btn-ghost !px-2 !py-1 text-alert" onClick={() => setToDelete(r)} aria-label={`Delete ${r.title}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <ReminderForm open={open} rem={editing} onClose={() => setOpen(false)} />
      <ConfirmDialog open={Boolean(toDelete)} title="Delete reminder?" onConfirm={remove} onCancel={() => setToDelete(null)} message={<p><b>{toDelete?.title}</b> will be deleted.</p>} />
    </div>
  )
}
