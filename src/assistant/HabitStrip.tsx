import { Check, Flame } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { addDays } from './data'
import { scheduledOn, streak, useHabits, weekStart } from './habits'

/** Today's habit check-ins, shown beside the task list. */
export default function HabitStrip() {
  const { user } = useAuth()
  const { habits, logsFor, toggle, today, error } = useHabits(400)
  const active = (habits ?? []).filter((h) => h.is_active)
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display text-lg text-maroon">Habits today</h3>
        <Link to="/personal?tab=habits" className="text-xs font-bold text-sepia hover:text-maroon">Manage</Link>
      </div>
      {error && <p className="mt-2 text-sm text-alert">{error}</p>}
      {habits && active.length === 0 && <p className="mt-2 text-sm text-sepia">No habits yet. Add one in the Habits tab.</p>}
      <ul className="mt-2 space-y-1.5">
        {active.map((h) => {
          const set = logsFor(h.id)
          const done = set.has(today)
          const due = scheduledOn(h, today)
          const s = streak(h, set, today)
          const weekCount = Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i)).filter((d) => set.has(d)).length
          return (
            <li key={h.id} className="flex items-center gap-2">
              <button
                onClick={() => toggle(h, today, user!.id)}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-leaf bg-leaf text-white' : 'border-latte bg-white hover:border-caramel'}`}
                aria-label={`${done ? 'Undo' : 'Log'} ${h.name} for today`}
              >
                {done ? <Check className="h-4 w-4" strokeWidth={3} /> : <span className="text-sm">{h.icon || '•'}</span>}
              </button>
              <span className={`flex-1 truncate text-sm ${due || done ? 'text-espresso' : 'text-sepia'}`}>
                {h.name}
                {h.frequency === 'weekly' && <span className="text-xs text-sepia"> · {weekCount}/{h.target_per_period} this week</span>}
                {h.frequency === 'daily' && !due && <span className="text-xs text-sepia"> · rest day</span>}
              </span>
              {s > 0 && <span className="flex items-center gap-0.5 text-xs font-bold text-caramel" title={`${s} ${h.frequency === 'weekly' ? 'week' : 'day'} streak`}><Flame className="h-3.5 w-3.5" />{s}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
