import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { addDays, friendly } from './data'

export interface Habit {
  id: string
  name: string
  description: string | null
  frequency: 'daily' | 'weekly'
  target_per_period: number
  days_of_week: number[] | null
  color: string | null
  icon: string | null
  start_date: string
  is_active: boolean
}
export interface HabitLog { id: string; habit_id: string; log_date: string; count: number }

const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay()
/** Monday-based week start */
export const weekStart = (d: string) => addDays(d, -((dow(d) + 6) % 7))

export function scheduledOn(h: Habit, d: string) {
  return h.frequency === 'weekly' || !h.days_of_week?.length || h.days_of_week.includes(dow(d))
}

/** Current streak: consecutive scheduled days (or weeks that met the target), counting back from today. */
export function streak(h: Habit, logs: Set<string>, today: string): number {
  if (h.frequency === 'weekly') {
    let n = 0
    let ws = weekStart(today)
    const countIn = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => logs.has(d)).length
    if (countIn(ws) < h.target_per_period) ws = addDays(ws, -7) // this week still in progress
    while (ws >= weekStart(h.start_date) && countIn(ws) >= h.target_per_period) { n++; ws = addDays(ws, -7) }
    return n
  }
  let n = 0
  let d = today
  if (!logs.has(d)) d = addDays(d, -1) // today isn't over yet
  for (let i = 0; i < 3650 && d >= h.start_date; i++, d = addDays(d, -1)) {
    if (!scheduledOn(h, d)) continue
    if (logs.has(d)) n++
    else break
  }
  return n
}

export function useHabits(days = 60) {
  const today = manilaToday()
  const [habits, setHabits] = useState<Habit[] | null>(null)
  const [logs, setLogs] = useState<HabitLog[]>([])
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [h, l] = await Promise.all([
      supabase.from('habits').select('*').order('created_at'),
      supabase.from('habit_logs').select('id, habit_id, log_date, count').gte('log_date', addDays(today, -days)),
    ])
    if (h.error || l.error) { setError(friendly(h.error ?? l.error)); return }
    setError(null); setHabits(h.data as Habit[]); setLogs(l.data as HabitLog[])
  }, [today, days])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const logsFor = (id: string) => new Set(logs.filter((l) => l.habit_id === id).map((l) => l.log_date))

  async function toggle(h: Habit, date: string, userId: string) {
    const existing = logs.find((l) => l.habit_id === h.id && l.log_date === date)
    const { error } = existing
      ? await supabase.from('habit_logs').delete().eq('id', existing.id)
      : await supabase.from('habit_logs').insert({ habit_id: h.id, user_id: userId, log_date: date })
    if (error) setError(friendly(error))
    emitDataChanged()
  }
  return { habits, logs, logsFor, toggle, error, reload: load, today }
}
