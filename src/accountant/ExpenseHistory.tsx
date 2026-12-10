import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { roleLabel, type Role } from '../lib/permissions'

interface Change { id: string; expense_id: string; expense_name: string | null; action: 'updated' | 'deleted'; changes: Record<string, { old: unknown; new: unknown }>; editor_name: string; changed_role: string | null; changed_at: string }

const FIELD: Record<string, string> = {
  amount: 'Amount', name: 'Description', category_id: 'Category', transaction_date: 'Date', payment_method: 'Paid with', supplier_id: 'Supplier',
  vendor_name: 'Vendor', description: 'Notes', receipt_path: 'Receipt', payment_status: 'Status', payment_date: 'Paid on', is_recurring: 'Recurring',
  recurrence_frequency: 'Repeats', created_by: 'Entered by',
}
const show = (k: string, v: unknown) => (v === null || v === undefined || v === '' ? '–' : k === 'amount' ? formatPeso(Number(v)) : k === 'receipt_path' ? 'photo attached' : k.endsWith('_id') || k === 'created_by' ? 'changed' : String(v))
const when = (ts: string) => new Date(ts).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })

/** Admin only: every change and deletion of an expense (the database writes this; nobody can edit it). */
export default function ExpenseHistory() {
  const { business } = useBusiness()
  const [rows, setRows] = useState<Change[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('expense_change_history', { p_business: business.id, p_limit: 500 })
    if (error) { setError(/expense_change_history|schema cache/.test(error.message) ? 'Run 0017_cafe_manager_payroll.sql in Supabase to turn on the change history.' : errorMessage(error)); return }
    setError(null); setRows(data as Change[])
  }, [business.id])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!rows) return <LoadingState />
  if (!rows.length) return <EmptyState title="No changes yet">Whenever anyone changes or deletes an expense, it’s recorded here: what changed, from what, to what, who did it and when.</EmptyState>
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="card p-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="min-w-0 break-words font-bold text-espresso">{r.action === 'deleted' ? 'Deleted: ' : ''}{r.expense_name ?? 'Expense'}</span>
            <span className="text-xs text-sepia">{when(r.changed_at)} · <b className="break-all">{r.editor_name}</b>{r.changed_role ? ` (${roleLabel(r.changed_role as Role)})` : ''}</span>
          </div>
          <ul className="mt-1 space-y-0.5 text-roast">
            {Object.entries(r.changes).map(([k, v]) => (
              <li key={k} className="break-words">
                <span className="text-sepia">{FIELD[k] ?? k}:</span>{' '}
                {r.action === 'deleted' ? <s>{show(k, v.old)}</s> : <><s className="text-sepia">{show(k, v.old)}</s> → <b>{show(k, v.new)}</b></>}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}
