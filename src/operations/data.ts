import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'

export interface Employee {
  id: string; full_name: string; nickname: string | null; position: string | null; phone: string | null; email: string | null
  hire_date: string | null; employment_status: 'active' | 'inactive' | 'terminated'; notes: string | null
  user_id?: string | null; login_email?: string | null
}
export interface Shift { id: string; employee_id: string; shift_date: string; start_time: string; end_time: string; position: string | null; notes: string | null }
export interface Attendance {
  id: string; employee_id: string; schedule_id: string | null; work_date: string; clock_in: string | null; clock_out: string | null; status: AttStatus; notes: string | null
  clock_in_source?: 'staff_app' | 'manager' | null; clock_out_source?: 'staff_app' | 'manager' | null; clock_in_ip?: string | null; clock_out_ip?: string | null
}
export type AttStatus = 'present' | 'late' | 'absent' | 'on_leave' | 'half_day' | 'day_off'
export type ChecklistType = 'opening' | 'closing' | 'cleaning' | 'custom'
export interface OpTask { id: string; task_date: string; template_item_id: string | null; checklist_type: ChecklistType; title: string; description: string | null; assigned_to: string | null; status: 'pending' | 'done' | 'skipped'; completed_at: string | null; notes: string | null }
export interface Incident { id: string; occurred_at: string; incident_type: string; severity: 'low' | 'medium' | 'high' | 'critical'; title: string; description: string | null; reported_by: string | null; status: 'open' | 'in_progress' | 'resolved'; resolved_at: string | null; resolution: string | null }
export interface Maintenance { id: string; equipment_name: string; maintenance_type: string; status: 'scheduled' | 'done' | 'cancelled'; performed_on: string | null; performed_by: string | null; cost: number | null; expense_id: string | null; next_due_date: string | null; notes: string | null }

export const ATT_STATUS: Record<AttStatus, { label: string; cls: string }> = {
  present: { label: 'Present', cls: 'bg-leaf/15 text-leaf' }, late: { label: 'Late', cls: 'bg-amber/25 text-roast' },
  absent: { label: 'Absent', cls: 'bg-alert/15 text-alert' }, on_leave: { label: 'On leave', cls: 'bg-latte text-roast' },
  half_day: { label: 'Half day', cls: 'bg-sage/25 text-leaf' }, day_off: { label: 'Day off', cls: 'bg-latte/60 text-sepia' },
}
export const CHECKLIST_LABEL: Record<ChecklistType, string> = { opening: 'Opening', closing: 'Closing', cleaning: 'Cleaning', custom: 'Other tasks' }
export const SEVERITY: Record<Incident['severity'], string> = { low: 'bg-latte/70 text-roast', medium: 'bg-amber/25 text-roast', high: 'bg-alert/15 text-alert', critical: 'bg-alert text-white' }
export const INCIDENT_TYPES = ['equipment', 'safety', 'customer', 'staff', 'supply', 'utility', 'other']
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')

export const empName = (e?: Employee | null) => (e ? e.nickname || e.full_name : 'Unassigned')
export const hhmm = (t: string | null | undefined) => {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export const clock = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }) : '–')
export const hoursBetween = (a: string | null, b: string | null) => (a && b ? (Date.parse(b) - Date.parse(a)) / 3_600_000 : null)
export const fmtDay = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { ...opts, timeZone: 'UTC' })

export function useEmployees() {
  const { business } = useBusiness()
  const [employees, setEmployees] = useState<Employee[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    const { data, error } = await supabase.from('employees').select('*').eq('business_id', business.id).order('full_name')
    setLoading(false)
    if (error) { setError(errorMessage(error)); return }
    setError(null); setEmployees(data as Employee[])
  }, [business.id])
  useEffect(() => { reload() }, [reload])
  useDataChanged(reload)
  return { employees, active: employees.filter((e) => e.employment_status === 'active'), loading, error, reload }
}
