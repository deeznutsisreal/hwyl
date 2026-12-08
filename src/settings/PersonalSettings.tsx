import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'
import { errorMessage } from '../lib/format'
import { Spinner } from '../components/States'

type Behavior = 'carry_over' | 'mark_missed'
interface Prefs { one_off_missed_behavior: Behavior; recurring_missed_behavior: Behavior; rollover_enabled: boolean; last_rollover_date: string | null }

/** Personal task carryover settings (stored on your profile). */
export default function PersonalSettings() {
  const { user } = useAuth()
  const [p, setP] = useState<Prefs | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    supabase.from('profiles').select('one_off_missed_behavior, recurring_missed_behavior, rollover_enabled, last_rollover_date').eq('id', user!.id).single()
      .then(({ data, error }) => (error ? setError(errorMessage(error)) : setP(data as Prefs)))
  }, [user])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!p) return
    setBusy(true); setSaved(false); setError(null)
    const { error } = await supabase.from('profiles').update({
      one_off_missed_behavior: p.one_off_missed_behavior, recurring_missed_behavior: p.recurring_missed_behavior, rollover_enabled: p.rollover_enabled,
    }).eq('id', user!.id)
    setBusy(false)
    if (error) setError(errorMessage(error)); else setSaved(true)
  }
  const sel = (k: 'one_off_missed_behavior' | 'recurring_missed_behavior', label: string, id: string) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <select id={id} className="input" value={p?.[k]} onChange={(e) => setP((x) => x && { ...x, [k]: e.target.value as Behavior })}>
        <option value="carry_over">Carry it over to the next day</option>
        <option value="mark_missed">Mark it as missed</option>
      </select>
    </div>
  )
  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-display text-xl text-maroon">Personal task carryover</h2>
      <p className="mt-1 text-sm text-sepia">What Mika does with unfinished tasks just after midnight (Manila time). Individual tasks can override this.</p>
      {error && <p className="mt-2 text-sm text-alert">{error}</p>}
      {p && (
        <form onSubmit={submit} className="mt-4 grid gap-4 md:grid-cols-2">
          {sel('one_off_missed_behavior', 'One-off tasks', 'pref-oneoff')}
          {sel('recurring_missed_behavior', 'Repeating tasks', 'pref-rec')}
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" className="accent-maroon" checked={p.rollover_enabled} onChange={(e) => setP({ ...p, rollover_enabled: e.target.checked })} />
            Run the automatic midnight carryover for me
          </label>
          <p className="text-xs text-sepia md:col-span-2">
            Last carryover: {p.last_rollover_date ?? 'never'}. A repeating task never shows twice on one day. If it’s already due today, yesterday’s unfinished copy is marked missed, whichever option you choose.
          </p>
          <div className="flex items-center gap-3 md:col-span-2">
            <button className="btn-primary" disabled={busy}>{busy ? <Spinner className="!h-4 !w-4" /> : <Save className="h-4 w-4" />} Save</button>
            {saved && <span className="flex items-center gap-1 text-sm font-bold text-leaf"><CheckCircle2 className="h-4 w-4" /> Saved</span>}
          </div>
        </form>
      )}
    </section>
  )
}
