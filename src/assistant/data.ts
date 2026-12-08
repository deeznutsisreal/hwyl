import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { emitDataChanged } from '../lib/events'

export type Priority = 'low' | 'medium' | 'high' | 'urgent'
export type RecurrenceType = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'interval'
export type OccStatus = 'pending' | 'completed' | 'cancelled' | 'missed'

export interface PersonalTask {
  id: string
  user_id: string
  title: string
  description: string | null
  category: string
  priority: Priority
  due_date: string | null
  recurrence_type: RecurrenceType
  recurrence_days: number[] | null
  recurrence_day_of_month: number | null
  recurrence_interval: number | null
  recurrence_start: string | null
  recurrence_end: string | null
  carryover_behavior: 'carry_over' | 'mark_missed' | null
  is_active: boolean
  cancelled_at: string | null
  created_at: string
}

export interface Occurrence {
  id: string
  task_id: string
  original_due_date: string
  active_date: string
  status: OccStatus
  carryover_count: number
  completed_at: string | null
  completed_on: string | null
  cancelled_at: string | null
  personal_tasks: PersonalTask
}

export const OCC_SELECT = '*, personal_tasks(*)'

export const TASK_CATEGORIES: { value: string; label: string; emoji: string }[] = [
  { value: 'health', label: 'Health & fitness', emoji: '💪' },
  { value: 'spiritual', label: 'Spiritual', emoji: '🙏' },
  { value: 'family', label: 'Family', emoji: '👨‍👩‍👧' },
  { value: 'business', label: 'Café / business', emoji: '☕' },
  { value: 'personal', label: 'Personal', emoji: '🌱' },
  { value: 'learning', label: 'Learning & reading', emoji: '📚' },
  { value: 'home', label: 'Home & errands', emoji: '🏠' },
  { value: 'finance', label: 'Money', emoji: '💰' },
]
export const categoryOf = (v: string) => TASK_CATEGORIES.find((c) => c.value === v) ?? { value: v, label: v, emoji: '•' }

export const PRIORITIES: { value: Priority; label: string; cls: string }[] = [
  { value: 'urgent', label: 'Urgent', cls: 'bg-alert text-white' },
  { value: 'high', label: 'High', cls: 'bg-maroon/15 text-maroon' },
  { value: 'medium', label: 'Medium', cls: 'bg-latte text-roast' },
  { value: 'low', label: 'Low', cls: 'bg-cream text-sepia' },
]
export const priorityOf = (p: Priority) => PRIORITIES.find((x) => x.value === p)!
export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function recurrenceLabel(t: PersonalTask): string {
  switch (t.recurrence_type) {
    case 'none': return 'One-off'
    case 'daily': return 'Every day'
    case 'weekdays': return 'Weekdays'
    case 'weekly': return 'Every ' + (t.recurrence_days ?? []).slice().sort().map((d) => WEEKDAYS[d]).join(', ')
    case 'monthly': return `Monthly on day ${t.recurrence_day_of_month}`
    case 'interval': return `Every ${t.recurrence_interval} days`
  }
}

export function shortDate(d: string | null | undefined): string {
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

export function addDays(d: string, n: number): string {
  return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
}

export async function setOccurrenceStatus(id: string, action: 'complete' | 'reopen' | 'dismiss') {
  const { error } = await supabase.rpc('set_task_occurrence_status', { p_occurrence: id, p_action: action })
  if (error) throw error
  emitDataChanged()
}

export async function runMyRollover(): Promise<{ carried: number; missed: number; generated: number } | null> {
  const { data, error } = await supabase.rpc('run_my_task_rollover')
  if (error) throw error
  emitDataChanged()
  return data as { carried: number; missed: number; generated: number } | null
}

export function friendly(err: unknown): string {
  const msg = errorMessage(err)
  if (/run_my_task_rollover|set_task_occurrence_status|process_my_reminders|schema cache/i.test(msg))
    return 'Mika’s database functions aren’t installed yet. Run 0010_personal_assistant.sql in Supabase.'
  if (/row-level security/i.test(msg)) return 'You don’t have permission to change this.'
  if (/reminders_check|personal_tasks_check/i.test(msg)) return 'Some details are missing for that schedule. Check the repeat settings.'
  return msg
}
