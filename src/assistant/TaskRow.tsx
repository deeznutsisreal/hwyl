import { useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Pencil, Repeat, RotateCcw, X } from 'lucide-react'
import { categoryOf, daysBetween, priorityOf, shortDate, type Occurrence } from './data'

/** One task line: tick box, details and quick actions. */
export default function TaskRow({ occ, today, onAction, onEdit, showDates = false }: {
  occ: Occurrence
  today: string
  onAction: (occ: Occurrence, action: 'complete' | 'reopen' | 'dismiss') => Promise<void>
  onEdit?: (occ: Occurrence) => void
  showDates?: boolean
}) {
  const t = occ.personal_tasks
  const [busy, setBusy] = useState(false)
  const done = occ.status === 'completed'
  const waiting = daysBetween(occ.original_due_date, today)
  const pr = priorityOf(t.priority)
  const cat = categoryOf(t.category)

  async function act(a: 'complete' | 'reopen' | 'dismiss') {
    setBusy(true)
    try { await onAction(occ, a) } finally { setBusy(false) }
  }

  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="group flex items-start gap-3 px-4 py-3">
      <button
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition ${done ? 'border-leaf bg-leaf text-white' : 'border-caramel bg-white hover:bg-amber/20'}`}
        onClick={() => act(done ? 'reopen' : 'complete')}
        disabled={busy || occ.status === 'cancelled' || occ.status === 'missed'}
        aria-label={done ? `Mark “${t.title}” as not done` : `Mark “${t.title}” as done`}
      >
        {done && <Check className="h-4 w-4" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <div className={`font-bold ${done ? 'text-sepia line-through' : 'text-espresso'}`}>{t.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-sepia">
          <span>{cat.emoji} {cat.label}</span>
          {t.priority !== 'medium' && <span className={`rounded-full px-2 py-0.5 font-bold ${pr.cls}`}>{pr.label}</span>}
          {t.recurrence_type !== 'none' && <span className="flex items-center gap-1"><Repeat className="h-3 w-3" />repeats</span>}
          {occ.carryover_count > 0 && occ.status === 'pending' && (
            <span className="rounded-full bg-amber/25 px-2 py-0.5 font-bold text-roast">
              Carried over · originally due {shortDate(occ.original_due_date)}{waiting > 0 ? ` (${waiting} day${waiting === 1 ? '' : 's'} ago)` : ''}
            </span>
          )}
          {showDates && <span>· {occ.status === 'completed' ? `done ${shortDate(occ.completed_on)}` : `for ${shortDate(occ.active_date)}`}</span>}
          {occ.status === 'missed' && <span className="rounded-full bg-latte px-2 py-0.5 font-bold">Missed</span>}
          {occ.status === 'cancelled' && <span className="rounded-full bg-latte px-2 py-0.5 font-bold">Dismissed</span>}
        </div>
        {t.description && <p className="mt-1 text-xs text-espresso/70">{t.description}</p>}
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
        {(occ.status === 'missed' || occ.status === 'cancelled') && (
          <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => act('reopen')} disabled={busy} title="Put back on today’s list"><RotateCcw className="h-4 w-4" /> Restore</button>
        )}
        {onEdit && <button className="btn-ghost !px-2 !py-1" onClick={() => onEdit(occ)} title="Edit task" aria-label={`Edit ${t.title}`}><Pencil className="h-4 w-4" /></button>}
        {occ.status === 'pending' && (
          <button className="btn-ghost !px-2 !py-1" onClick={() => act('dismiss')} disabled={busy} title="Dismiss for today (kept in history)" aria-label={`Dismiss ${t.title}`}><X className="h-4 w-4" /></button>
        )}
      </div>
    </motion.li>
  )
}
