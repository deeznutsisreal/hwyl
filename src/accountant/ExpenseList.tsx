import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDownUp, Check, Download, Eye, Pencil, Plus, Repeat, Search, Trash2, Upload } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged } from '../lib/events'
import { ConfirmDialog, Modal } from '../components/Modal'
import { useAuth } from '../auth/AuthProvider'
import { usePerms } from '../lib/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import {
  PAYMENT_METHODS, PL_CLASS, currentMonth, explainError, fetchExpenses, formatDate, monthLabel, monthRange, openReceipt,
  paymentMethodLabel, removeReceipt, shiftMonth, type Category, type Expense, type Supplier,
} from './data'
import ExpenseForm, { type ExpenseDraft } from './ExpenseForm'

type Preset = 'this_month' | 'last_month' | 'last_3' | 'this_year' | 'custom'
const PAGE = 25

function rangeFor(preset: Preset, custom: { from: string; to: string }) {
  const cm = currentMonth()
  switch (preset) {
    case 'this_month': return monthRange(cm)
    case 'last_month': return monthRange(shiftMonth(cm, -1))
    case 'last_3': return { from: monthRange(shiftMonth(cm, -2)).from, to: monthRange(cm).to }
    case 'this_year': return { from: `${cm.slice(0, 4)}-01-01`, to: `${cm.slice(0, 4)}-12-31` }
    default: return custom
  }
}

export default function ExpenseList({ categories, suppliers, reloadSuppliers, onImport, refreshKey }: {
  categories: Category[]
  suppliers: Supplier[]
  reloadSuppliers: () => void
  onImport: () => void
  refreshKey: number
}) {
  const { business } = useBusiness()
  const { user } = useAuth()
  const { can } = usePerms()
  const canEdit = can('expenses.edit_all')          // Admin: any field
  const canAdd = can('expenses.add')
  const canDelete = can('expenses.delete')
  const canImport = can('expenses.import')
  const ownOnly = !can('expenses.view_all')          // Cafe Manager: sees and edits (amount only) their own
  const [amountFor, setAmountFor] = useState<Expense | null>(null)
  const [preset, setPreset] = useState<Preset>('this_month')
  const [custom, setCustom] = useState(() => monthRange(currentMonth()))
  const [categoryId, setCategoryId] = useState('')
  const [status, setStatus] = useState<'' | 'paid' | 'unpaid'>('')
  const [method, setMethod] = useState('')
  const [recurringOnly, setRecurringOnly] = useState(false)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'date' | 'amount'>('date')
  const [page, setPage] = useState(0)

  const [rows, setRows] = useState<Expense[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [draft, setDraft] = useState<ExpenseDraft | null>(null)
  const [toDelete, setToDelete] = useState<Expense | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const range = rangeFor(preset, custom)

  const load = useCallback(async () => {
    setError(null)
    try {
      setRows(await fetchExpenses(business.id, range.from, range.to))
    } catch (err) {
      setError(explainError(err))
    }
  }, [business.id, range.from, range.to])

  useEffect(() => { setRows(null); load() }, [load, refreshKey])
  useEffect(() => setPage(0), [preset, custom, categoryId, status, method, recurringOnly, q, sort])

  const filtered = useMemo(() => {
    if (!rows) return []
    const needle = q.trim().toLowerCase()
    const out = rows.filter((r) =>
      (!categoryId || r.category_id === categoryId) &&
      (!status || r.payment_status === status) &&
      (!method || r.payment_method === method) &&
      (!recurringOnly || r.is_recurring || r.recurring_parent_id) &&
      (!needle || [r.name, r.vendor_name, r.suppliers?.name, r.description, r.expense_categories?.name].some((t) => t?.toLowerCase().includes(needle))),
    )
    if (sort === 'amount') out.sort((a, b) => b.amount - a.amount)
    return out
  }, [rows, categoryId, status, method, recurringOnly, q, sort])

  const totals = useMemo(() => {
    const t = { all: 0, paid: 0, unpaid: 0, unpaidCount: 0 }
    for (const r of filtered) {
      t.all += r.amount
      if (r.payment_status === 'paid') t.paid += r.amount
      else { t.unpaid += r.amount; t.unpaidCount++ }
    }
    return t
  }, [filtered])

  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE)
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))

  async function markPaid(r: Expense) {
    setBusyId(r.id); setActionError(null)
    const { error } = await supabase.from('expenses').update({ payment_status: 'paid', payment_date: manilaToday() }).eq('id', r.id)
    if (error) setActionError(explainError(error))
    else emitDataChanged()
    await load()
    setBusyId(null)
  }

  async function confirmDelete() {
    if (!toDelete) return
    setBusyId(toDelete.id); setActionError(null)
    const { error } = await supabase.from('expenses').delete().eq('id', toDelete.id)
    if (error) setActionError(explainError(error))
    else { await removeReceipt(toDelete.receipt_path); emitDataChanged() }
    setToDelete(null)
    setBusyId(null)
    await load()
  }

  function exportCsv() {
    const headers = ['Date', 'Expense', 'Category', 'Type', 'Amount (PHP)', 'Payment method', 'Status', 'Date paid', 'Supplier / vendor', 'Recurring', 'Notes', 'Has receipt', 'Recorded at']
    const data = filtered.map((r) => [
      r.transaction_date, r.name, r.expense_categories?.name ?? '', r.expense_categories ? PL_CLASS[r.expense_categories.pl_class].short : '',
      r.amount.toFixed(2), paymentMethodLabel(r.payment_method), r.payment_status === 'paid' ? 'Paid' : 'Unpaid', r.payment_date ?? '',
      r.suppliers?.name ?? r.vendor_name ?? '', r.is_recurring ? r.recurrence_frequency : r.recurring_parent_id ? 'repeat payment' : '',
      r.description ?? '', r.receipt_path ? 'yes' : 'no', new Date(r.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }),
    ])
    downloadCsv(`HWYL expenses ${range.from} to ${range.to}.csv`, toCsv(headers, data))
  }

  const periodLabel = preset === 'this_month' || preset === 'last_month' ? monthLabel(range.from.slice(0, 7)) : `${formatDate(range.from)} – ${formatDate(range.to)}`
  const filtersOn = Boolean(categoryId || status || method || recurringOnly || q)

  return (
    <div className="space-y-4">
      {ownOnly && (
        <p className="rounded-xl bg-cream/80 p-3 text-sm text-roast">
          You see the expenses <b>you</b> entered. After saving, you can change only the <b>amount</b>; anything else (or deleting) needs the owner.
        </p>
      )}
      {/* Filters */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="f-period">Period</label>
            <select id="f-period" className="input !w-auto" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              <option value="this_month">This month</option>
              <option value="last_month">Last month</option>
              <option value="last_3">Last 3 months</option>
              <option value="this_year">This year</option>
              <option value="custom">Custom dates…</option>
            </select>
          </div>
          {preset === 'custom' && (
            <>
              <div><label className="label" htmlFor="f-from">From</label><input id="f-from" type="date" className="input !w-auto" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></div>
              <div><label className="label" htmlFor="f-to">To</label><input id="f-to" type="date" className="input !w-auto" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></div>
            </>
          )}
          <div className="min-w-[180px] flex-1">
            <label className="label" htmlFor="f-q">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-sepia/60" />
              <input id="f-q" className="input !pl-9" placeholder="Name, vendor, notes…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="f-cat">Category</label>
            <select id="f-cat" className="input !w-auto" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-status">Status</label>
            <select id="f-status" className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value as '' | 'paid' | 'unpaid')}>
              <option value="">Paid & unpaid</option>
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-method">Method</label>
            <select id="f-method" className="input !w-auto" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="">Any method</option>
              {PAYMENT_METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm font-bold text-roast">
            <input type="checkbox" className="accent-maroon" checked={recurringOnly} onChange={(e) => setRecurringOnly(e.target.checked)} /> Recurring only
          </label>
          {filtersOn && (
            <button className="btn-ghost !px-2 pb-2 text-xs" onClick={() => { setCategoryId(''); setStatus(''); setMethod(''); setRecurringOnly(false); setQ('') }}>Clear filters</button>
          )}
        </div>
      </div>

      {/* Totals + actions */}
      <div className="flex flex-wrap items-stretch gap-3">
        <div className="card min-w-[150px] flex-1 p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-sepia">Total · {periodLabel}</div>
          <div className="mt-1 font-display text-2xl text-espresso">{rows ? formatPeso(totals.all) : '…'}</div>
          <div className="text-xs text-sepia">{filtered.length} expense{filtered.length === 1 ? '' : 's'}{filtersOn ? ' (filtered)' : ''}</div>
        </div>
        <div className="card min-w-[150px] flex-1 p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-sepia">Paid</div>
          <div className="mt-1 font-display text-2xl text-leaf">{rows ? formatPeso(totals.paid) : '…'}</div>
          <div className="text-xs text-sepia">Money already out</div>
        </div>
        <div className="card min-w-[150px] flex-1 p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-sepia">Unpaid</div>
          <div className={`mt-1 font-display text-2xl ${totals.unpaidCount ? 'text-caramel' : 'text-espresso'}`}>{rows ? formatPeso(totals.unpaid) : '…'}</div>
          <div className="text-xs text-sepia">{totals.unpaidCount} bill{totals.unpaidCount === 1 ? '' : 's'} still to pay</div>
        </div>
        <div className="flex flex-col justify-center gap-2">
          {canAdd && (
            <button className="btn-primary" onClick={() => { setDraft(null); setFormOpen(true) }}>
              <Plus className="h-4 w-4" /> Add expense
            </button>
          )}
          <div className="flex gap-2">
            {canImport && <button className="btn-ghost border border-latte" onClick={onImport}><Upload className="h-4 w-4" /> Import</button>}
            <button className="btn-ghost border border-latte" onClick={exportCsv} disabled={!filtered.length}><Download className="h-4 w-4" /> Export</button>
          </div>
        </div>
      </div>

      {actionError && <ErrorState message={actionError} />}

      {/* Table */}
      <div className="card overflow-hidden">
        {error && <div className="p-4"><ErrorState message={error} onRetry={load} /></div>}
        {!error && !rows && <LoadingState label="Loading expenses…" />}
        {!error && rows && filtered.length === 0 && (
          <div className="p-4">
            <EmptyState title={rows.length ? 'No expenses match these filters' : `No expenses recorded for ${periodLabel}`}>
              {!rows.length && canImport && <p>Click <b>Add expense</b> to record your first one, or <b>Import</b> a spreadsheet.</p>}
            </EmptyState>
          </div>
        )}
        {!error && rows && filtered.length > 0 && (
          <>
            <div className="flex items-center justify-between border-b border-latte px-4 py-2 text-xs text-sepia">
              <span>Showing {page * PAGE + 1}–{Math.min(filtered.length, (page + 1) * PAGE)} of {filtered.length}</span>
              <button className="flex items-center gap-1 font-bold hover:text-maroon" onClick={() => setSort(sort === 'date' ? 'amount' : 'date')}>
                <ArrowDownUp className="h-3.5 w-3.5" /> Sorted by {sort === 'date' ? 'newest' : 'largest amount'}
              </button>
            </div>
            <ul className="divide-y divide-latte">
              {pageRows.map((r) => {
                const cls = r.expense_categories?.pl_class
                return (
                  <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-cream/50 md:grid-cols-[90px_1fr_170px_150px_120px_auto]">
                    <div className="hidden text-sm text-sepia md:block">{formatDate(r.transaction_date)}</div>
                    <div className="min-w-0">
                      <div className="flex items-start gap-2 md:items-center">
                        <span className="min-w-0 break-words font-bold text-espresso md:truncate">{r.name}</span>
                        {(r.is_recurring || r.recurring_parent_id) && <Repeat className="h-3.5 w-3.5 shrink-0 text-sepia" aria-label="Recurring" />}
                      </div>
                      <div className="break-words text-xs text-sepia md:truncate">
                        <span className="md:hidden">{formatDate(r.transaction_date)} · </span>
                        {r.suppliers?.name ?? r.vendor_name ?? 'No vendor'} · {paymentMethodLabel(r.payment_method)}
                        {r.description ? ` · ${r.description}` : ''}
                      </div>
                    </div>
                    <div className="hidden items-center gap-2 text-sm md:flex">
                      {cls && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PL_CLASS[cls].color }} title={PL_CLASS[cls].label} />}
                      <span className="truncate">{r.expense_categories?.name}</span>
                    </div>
                    <div className="hidden md:block">
                      {r.payment_status === 'paid'
                        ? <span className="text-xs font-bold text-leaf">Paid {formatDate(r.payment_date)}</span>
                        : <span className="rounded-full bg-amber/25 px-2 py-0.5 text-xs font-bold text-sepia">Unpaid</span>}
                    </div>
                    <div className="self-start whitespace-nowrap text-right font-bold tabular-nums text-espresso md:self-center">
                      {formatPeso(r.amount)}
                      <div className="text-xs font-bold md:hidden">{r.payment_status === 'paid' ? <span className="text-leaf">Paid</span> : <span className="text-caramel">Unpaid</span>}</div>
                    </div>
                    <div className="col-span-2 flex justify-end gap-1 md:col-span-1">
                      {r.payment_status === 'unpaid' && canEdit && (
                        <button className="btn-ghost !px-2 !py-1 text-xs text-leaf" onClick={() => markPaid(r)} disabled={busyId === r.id} title="Mark as paid today">
                          <Check className="h-4 w-4" /> Paid
                        </button>
                      )}
                      {r.receipt_path && (
                        <button className="btn-ghost !px-2 !py-1" onClick={() => openReceipt(r.receipt_path!).catch((e) => setActionError(explainError(e)))} title="View receipt" aria-label="View receipt">
                          <Eye className="h-4 w-4" />
                        </button>
                      )}
                      {canEdit && <button className="btn-ghost !px-2 !py-1" onClick={() => { setDraft(r); setFormOpen(true) }} title="Edit" aria-label={`Edit ${r.name}`}><Pencil className="h-4 w-4" /></button>}
                      {!canEdit && can('expenses.edit_own_amount') && r.created_by === user?.id && (
                        <button className="btn-ghost !px-2 !py-1" onClick={() => setAmountFor(r)} title="Change amount" aria-label={`Change amount of ${r.name}`}><Pencil className="h-4 w-4" /></button>
                      )}
                      {canDelete && <button className="btn-ghost !px-2 !py-1 text-alert" onClick={() => setToDelete(r)} title="Delete" aria-label={`Delete ${r.name}`}><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  </li>
                )
              })}
            </ul>
            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-latte px-4 py-2">
                <button className="btn-ghost !py-1 text-xs" disabled={page === 0} onClick={() => setPage(page - 1)}>← Newer</button>
                <span className="text-xs text-sepia">Page {page + 1} of {pages}</span>
                <button className="btn-ghost !py-1 text-xs" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Older →</button>
              </div>
            )}
          </>
        )}
      </div>

      {canAdd && (
        <button
          className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-maroon text-cream shadow-[var(--shadow-pop)] md:hidden"
          onClick={() => { setDraft(null); setFormOpen(true) }}
          aria-label="Add expense"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      <ExpenseForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        draft={draft}
        categories={categories}
        suppliers={suppliers}
        onSaved={load}
        onSuppliersChanged={reloadSuppliers}
      />
      <AmountEdit expense={amountFor} onClose={() => setAmountFor(null)} onSaved={load} />
      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete this expense?"
        message={toDelete && (
          <p>
            <b>{toDelete.name}</b> — {formatPeso(toDelete.amount)} on {formatDate(toDelete.transaction_date)}.
            {toDelete.receipt_path ? ' Its receipt will be deleted too.' : ''} This can’t be undone.
          </p>
        )}
        busy={busyId === toDelete?.id}
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      />
    </div>
  )
}

/** Cafe Manager: change only the amount of an expense they entered (the database enforces the same). */
function AmountEdit({ expense, onClose, onSaved }: { expense: Expense | null; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (expense) { setValue(String(expense.amount)); setErr(null) } }, [expense])
  if (!expense) return null
  const e = expense
  async function save(ev: React.FormEvent) {
    ev.preventDefault()
    const amount = Math.round(Number(value.replace(/,/g, '')) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) { setErr('Amount must be more than ₱0.'); return }
    if (amount === e.amount) { onClose(); return }
    setBusy(true); setErr(null)
    const { data, error } = await supabase.from('expenses').update({ amount }).eq('id', e.id).select('id')
    setBusy(false)
    if (error) setErr(explainError(error))
    else if (!data?.length) setErr('You can only change expenses you entered.')
    else { emitDataChanged(); onSaved(); onClose() }
  }
  return (
    <Modal open onClose={onClose} title="Change the amount">
      <form onSubmit={save} className="space-y-3">
        <div className="rounded-xl bg-cream/70 p-3 text-sm text-roast">
          <div className="break-words font-bold text-espresso">{e.name}</div>
          <div className="break-words text-xs text-sepia">{formatDate(e.transaction_date)} · {e.expense_categories?.name ?? 'Uncategorized'}{e.vendor_name ? ` · ${e.vendor_name}` : e.suppliers?.name ? ` · ${e.suppliers.name}` : ''}</div>
        </div>
        <div>
          <label className="label" htmlFor="amt">Amount (₱)</label>
          <input id="amt" className="input" inputMode="decimal" value={value} onChange={(ev) => setValue(ev.target.value)} autoFocus />
        </div>
        <p className="text-xs text-sepia">Only the amount can be changed. The change is recorded (old and new amount, who, when) for the owner.</p>
        {err && <p className="text-sm text-alert" role="alert">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save amount'}</button>
        </div>
      </form>
    </Modal>
  )
}
