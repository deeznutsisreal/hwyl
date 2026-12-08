import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, CalendarHeart, Stethoscope } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useDataChanged } from '../lib/events'

interface Row { id: string; title: string; reminder_type: string; next_trigger_at: string; location: string | null }

const fmt = (iso: string) => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The next few reminders, important dates and appointments. */
export default function UpcomingReminders() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('reminders').select('id, title, reminder_type, next_trigger_at, location')
      .eq('is_active', true).not('next_trigger_at', 'is', null).order('next_trigger_at').limit(5)
    setRows((data as Row[]) ?? [])
  }, [])
  useEffect(() => { load() }, [load])
  useDataChanged(load)
  const Icon = (t: string) => (t === 'appointment' ? Stethoscope : t === 'important_date' ? CalendarHeart : Bell)
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-lg text-maroon">Coming up</h3>
        <Link to="/personal?tab=reminders" className="text-xs font-bold text-sepia hover:text-maroon">Manage</Link>
      </div>
      {rows && rows.length === 0 && <p className="mt-2 text-sm text-sepia">No reminders scheduled.</p>}
      <ul className="mt-2 space-y-2">
        {(rows ?? []).map((r) => {
          const I = Icon(r.reminder_type)
          return (
            <li key={r.id} className="flex gap-2 text-sm">
              <I className="mt-0.5 h-4 w-4 shrink-0 text-caramel" />
              <span className="min-w-0"><span className="block truncate font-bold text-espresso">{r.title}</span><span className="text-xs text-sepia">{fmt(r.next_trigger_at)}{r.location ? ` · ${r.location}` : ''}</span></span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
