import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Plus, Repeat, StopCircle } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { formatPeso, manilaToday } from '../lib/format'
import { ConfirmDialog } from '../components/Modal'
import { emitDataChanged } from '../lib/events'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { EXPENSE_SELECT, FREQUENCIES, explainError, formatDate, nextDueDate, type Category, type Expense, type Supplier } from './data'
import ExpenseForm, { type ExpenseDraft } from './ExpenseForm'

interface Series {
  root: Expense
  lastDate: string
  lastPaid: boolean
  payments: number
  nextDue: string
  state: 'overdue' | 'soon' | 'later'
}

const MONTHLY_FACTOR = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 }

export default function RecurringTab({ categories, suppliers, reloadSuppliers, onChanged, refreshKey }: {
  categories: Category[]
  suppliers: Supplier[]
  reloadSuppliers: () => void
  onChanged: () => void
  refreshKey: number
}) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [series, setSeries] = useState<Series[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<ExpenseDraft | null>(null)
  const [stopping, setStopping] = useState<Expense | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      const { data: roots, error } = await supabase.from('expenses').select(EXPENSE_SELECT)
        .eq('business_id', business.id).eq('is_recurring', true).order('name')
      if (error) throw error
      const ids = (roots ?? []).map((r) => r.id)
      const children: { recurring_parent_id: string; transaction_date: string; payment_status: string }[] = []
      if (ids.length) {
        const { data, error: cErr } = await supabase.from('expenses').select('recurring_parent_id, transaction_date, payment_status').in('recurring_parent_id', ids)
        if (cErr) throw cErr
        children.push(...(data ?? []))
      }
      const today = manilaToday()
      const soon = new Date(Date.parse(today + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10)
      setSeries((roots ?? []).map((raw): Series => {
        const root = { ...raw, amount: Number(raw.amount) } as Expense
        const mine = children.filter((c) => c.recurring_parent_id === root.id)
        const all = [{ date: root.transaction_date, paid: root.payment_status === 'paid' }, ...mine.map((c) => ({ date: c.transaction_date, paid: c.payment_status === 'paid' }))]
        const last = all.reduce((a, b) => (b.date > a.date ? b : a))
        const nextDue = nextDueDate(last.date, root.recurrence_frequency!)
        return {
          root, lastDate: last.date, lastPaid: last.paid, payments: all.length, nextDue,
          state: nextDue < today ? 'overdue' : nextDue <= soon ? 'soon' : 'later',
        }
      }).sort((a, b) => a.nextDue.localeCompare(b.nextDue)))
    } catch (err) {
      setError(explainError(err))
    }
  }, [business.id])

  useEffect(() => { load() }, [load, refreshKey])

  const monthly = useMemo(() => (series ?? []).reduce((s, x) => s + x.root.amount * MONTHLY_FACTOR[x.root.recurrence_frequency!], 0), [series])

  function recordNext(s: Series) {
    const r = s.root
    setDraft({
      name: r.name, category_id: r.category_id, amount: r.amount, payment_method: r.payment_method,
      supplier_id: r.supplier_id, vendor_name: r.vendor_name, description: r.description,
      transaction_date: s.nextDue, payment_status: 'unpaid', payment_date: null,
      is_recurring: false, recurring_parent_id: r.id,
    })
  }

  async function stop() {
    if (!stopping) return
    setBusy(true)
    const { error } = await supabase.from('expenses').update({ is_recurring: false, recurrence_frequency: null }).eq('id', stopping.id)
    if (error) setError(explainError(error))
    setBusy(false)
    setStopping(null)
    emitDataChanged()
    load()
    onChanged()
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <CalendarClock className="h-8 w-8 text-maroon" />
        <div className="flex-1">
          <div className="font-display text-lg text-espresso">Recurring bills</div>
          <p className="text-sm text-sepia">Bills marked “Recurring” when you add them. Lito works out when the next one is due. Nothing is recorded automatically. Click <b>Record next</b> when the bill arrives.</p>
        </div>
        {series && series.length > 0 && (
          <div className="text-right">
            <div className="text-xs font-bold uppercase tracking-wide text-sepia">About per month</div>
            <div className="font-display text-2xl text-espresso">{formatPeso(monthly)}</div>
          </div>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !series && <LoadingState />}
      {series && series.length === 0 && (
        <EmptyState title="No recurring bills yet">
          <p>When adding rent, electricity or internet, tick <b>Recurring bill</b> and choose how often. It will appear here.</p>
        </EmptyState>
      )}
      {series && series.length > 0 && (
        <ul className="card divide-y divide-latte">
          {series.map((s) => (
            <li key={s.root.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Repeat className="h-4 w-4 text-sepia" />
              <div className="min-w-[180px] flex-1">
                <div className="font-bold text-espresso">{s.root.name}</div>
                <div className="text-xs text-sepia">
                  {FREQUENCIES.find((f) => f.value === s.root.recurrence_frequency)?.label} · {s.root.expense_categories?.name} · {s.root.suppliers?.name ?? s.root.vendor_name ?? 'No vendor'}
                </div>
                <div className="text-xs text-sepia">Last recorded {formatDate(s.lastDate)} ({s.lastPaid ? 'paid' : 'unpaid'}) · {s.payments} payment{s.payments === 1 ? '' : 's'} on record</div>
              </div>
              <div className="text-right">
                <div className="font-bold tabular-nums">{formatPeso(s.root.amount)}</div>
                <div className={`text-xs font-bold ${s.state === 'overdue' ? 'text-alert' : s.state === 'soon' ? 'text-caramel' : 'text-sepia'}`}>
                  {s.state === 'overdue' ? 'Overdue since ' : 'Next due '}{formatDate(s.nextDue)}
                </div>
              </div>
              {canEdit && (
                <div className="flex gap-1">
                  <button className="btn-primary !px-3 !py-1.5 text-xs" onClick={() => recordNext(s)}><Plus className="h-4 w-4" /> Record next</button>
                  <button className="btn-ghost !px-2 !py-1.5 text-xs" onClick={() => setStopping(s.root)} title="Stop repeating"><StopCircle className="h-4 w-4" /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <ExpenseForm open={Boolean(draft)} onClose={() => setDraft(null)} draft={draft} categories={categories} suppliers={suppliers}
        onSaved={() => { load(); onChanged() }} onSuppliersChanged={reloadSuppliers} />
      <ConfirmDialog open={Boolean(stopping)} title="Stop this recurring bill?" confirmLabel="Stop repeating" busy={busy}
        message={<p><b>{stopping?.name}</b> will no longer appear here. Past payments stay in your records.</p>}
        onConfirm={stop} onCancel={() => setStopping(null)} />
    </div>
  )
}
