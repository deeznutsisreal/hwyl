import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Eye, Paperclip, Trash2 } from 'lucide-react'
import { Modal } from '../components/Modal'
import { Spinner } from '../components/States'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { usePerms } from '../lib/permissions'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { emitDataChanged } from '../lib/events'
import {
  FREQUENCIES, PAYMENT_METHODS, PL_CLASS, RECEIPT_MAX, RECEIPT_TYPES, explainError, openReceipt, removeReceipt, uploadReceipt,
  type Category, type Expense, type Frequency, type PaymentStatus, type PlClass, type Supplier,
} from './data'

export type ExpenseDraft = Partial<Expense>

interface FormState {
  name: string
  category_id: string
  amount: string
  transaction_date: string
  payment_method: string
  supplierMode: 'existing' | 'typed'
  supplier_id: string
  vendor_name: string
  saveAsSupplier: boolean
  description: string
  is_recurring: boolean
  recurrence_frequency: Frequency
  payment_status: PaymentStatus
  payment_date: string
}

function initialState(d: ExpenseDraft | null): FormState {
  const today = manilaToday()
  return {
    name: d?.name ?? '',
    category_id: d?.category_id ?? '',
    amount: d?.amount !== undefined && d?.amount !== null ? String(d.amount) : '',
    transaction_date: d?.transaction_date ?? today,
    payment_method: d?.payment_method ?? 'cash',
    supplierMode: d?.supplier_id ? 'existing' : d?.vendor_name ? 'typed' : 'existing',
    supplier_id: d?.supplier_id ?? '',
    vendor_name: d?.vendor_name ?? '',
    saveAsSupplier: false,
    description: d?.description ?? '',
    is_recurring: d?.is_recurring ?? false,
    recurrence_frequency: d?.recurrence_frequency ?? 'monthly',
    payment_status: d?.payment_status ?? 'paid',
    payment_date: d?.payment_date ?? (d?.payment_status === 'unpaid' ? '' : d?.transaction_date ?? today),
  }
}

export default function ExpenseForm({ open, onClose, draft, categories, suppliers, onSaved, onSuppliersChanged }: {
  open: boolean
  onClose: () => void
  /** An existing expense (has id) to edit, or prefilled values for a new one. */
  draft: ExpenseDraft | null
  categories: Category[]
  suppliers: Supplier[]
  onSaved: () => void
  onSuppliersChanged: () => void
}) {
  const { business } = useBusiness()
  const { user } = useAuth()
  const { can } = usePerms()
  const canSaveSupplier = can('expenses.manage_lists')
  const editing = Boolean(draft?.id)
  const [f, setF] = useState<FormState>(() => initialState(draft))
  const [file, setFile] = useState<File | null>(null)
  const [removeExisting, setRemoveExisting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setF(initialState(draft))
      setFile(null)
      setRemoveExisting(false)
      setError(null)
    }
  }, [open, draft])

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }))
  const activeCats = categories.filter((c) => c.is_active || c.id === f.category_id)
  const activeSuppliers = suppliers.filter((s) => s.is_active || s.id === f.supplier_id)
  const selectedCat = categories.find((c) => c.id === f.category_id)

  function pickFile(fl: File | undefined) {
    setError(null)
    if (!fl) return
    if (!RECEIPT_TYPES.includes(fl.type)) return setError('Receipts must be a photo (JPG, PNG, WebP, HEIC) or a PDF.')
    if (fl.size > RECEIPT_MAX) return setError('That file is over 10 MB. Please use a smaller photo.')
    setFile(fl)
    setRemoveExisting(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const amount = Math.round(Number(f.amount.replace(/,/g, '')) * 100) / 100
    if (!f.name.trim()) return setError('Please enter what the expense was for.')
    if (!f.category_id) return setError('Please choose a category.')
    if (!Number.isFinite(amount) || amount <= 0) return setError('Amount must be more than ₱0.')
    if (f.payment_status === 'paid' && !f.payment_date) return setError('Please enter the date it was paid.')

    setBusy(true)
    try {
      // Optionally create a supplier from the typed vendor name
      let supplierId: string | null = f.supplierMode === 'existing' ? f.supplier_id || null : null
      let vendorName: string | null = f.supplierMode === 'typed' ? f.vendor_name.trim() || null : null
      if (f.supplierMode === 'typed' && vendorName && f.saveAsSupplier && canSaveSupplier) {
        const { data, error } = await supabase.from('suppliers').insert({ business_id: business.id, name: vendorName }).select('id').single()
        if (error) throw error
        supplierId = data.id
        vendorName = null
        onSuppliersChanged()
      }

      const row = {
        business_id: business.id,
        name: f.name.trim(),
        category_id: f.category_id,
        amount,
        transaction_date: f.transaction_date,
        payment_method: f.payment_method,
        supplier_id: supplierId,
        vendor_name: vendorName,
        description: f.description.trim() || null,
        is_recurring: f.is_recurring,
        recurrence_frequency: f.is_recurring ? f.recurrence_frequency : null,
        payment_status: f.payment_status,
        payment_date: f.payment_status === 'paid' ? f.payment_date : null,
        recurring_parent_id: draft?.recurring_parent_id ?? null,
      }

      let id = draft?.id
      if (editing) {
        const { error } = await supabase.from('expenses').update(row).eq('id', id!)
        if (error) throw error

        // Receipt changes (editing)
        const oldPath = draft?.receipt_path ?? null
        if (file) {
          const path = await uploadReceipt(business.id, id!, file)
          const { error } = await supabase.from('expenses').update({ receipt_path: path }).eq('id', id!)
          if (error) throw error
          if (oldPath) await removeReceipt(oldPath)
        } else if (removeExisting && oldPath) {
          const { error } = await supabase.from('expenses').update({ receipt_path: null }).eq('id', id!)
          if (error) throw error
          await removeReceipt(oldPath)
        }
      } else {
        // New expense: the receipt is uploaded first and saved WITH the expense,
        // so attaching it is part of creating it (not a later change).
        id = crypto.randomUUID()
        const path = file ? await uploadReceipt(business.id, id, file) : null
        const { error } = await supabase.from('expenses').insert({ ...row, id, receipt_path: path, created_by: user?.id })
        if (error) {
          if (path) await removeReceipt(path)
          throw error
        }
      }

      emitDataChanged()
      onSaved()
      onClose()
    } catch (err) {
      setError(explainError(err))
    } finally {
      setBusy(false)
    }
  }

  const groups: PlClass[] = ['operating', 'cogs_purchase', 'capital']

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={editing ? 'Edit expense' : draft?.recurring_parent_id ? 'Record next payment' : 'Add expense'}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="label" htmlFor="ex-name">What was it for? *</label>
          <input id="ex-name" className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. December rent, Meralco bill, 5kg house blend" autoFocus />
        </div>

        <div>
          <label className="label" htmlFor="ex-amount">Amount (₱) *</label>
          <input id="ex-amount" className="input" inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^0-9.,]/g, ''))} placeholder="0.00" />
        </div>
        <div>
          <label className="label" htmlFor="ex-date">Date of expense *</label>
          <input id="ex-date" type="date" className="input" value={f.transaction_date} onChange={(e) => set('transaction_date', e.target.value)} required />
        </div>

        <div className="sm:col-span-2">
          <label className="label" htmlFor="ex-cat">Category *</label>
          <select id="ex-cat" className="input" value={f.category_id} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">Choose a category…</option>
            {groups.map((g) => (
              <optgroup key={g} label={PL_CLASS[g].label}>
                {activeCats.filter((c) => c.pl_class === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            ))}
          </select>
          {selectedCat && <p className="mt-1 text-xs text-sepia">{PL_CLASS[selectedCat.pl_class].help}</p>}
        </div>

        <div className="sm:col-span-2">
          <div className="label">Vendor or supplier</div>
          <div className="mb-2 flex gap-1.5">
            {(['existing', 'typed'] as const).map((m) => (
              <button key={m} type="button" onClick={() => set('supplierMode', m)}
                className={`rounded-full border px-3 py-1 text-xs font-bold ${f.supplierMode === m ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`}>
                {m === 'existing' ? 'Saved supplier' : 'Type a name'}
              </button>
            ))}
          </div>
          {f.supplierMode === 'existing' ? (
            <select className="input" value={f.supplier_id} onChange={(e) => set('supplier_id', e.target.value)} aria-label="Supplier">
              <option value="">{activeSuppliers.length ? 'None' : 'No saved suppliers yet — use “Type a name”'}</option>
              {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : (
            <div className="space-y-2">
              <input className="input" value={f.vendor_name} onChange={(e) => set('vendor_name', e.target.value)} placeholder="e.g. Meralco, SM Supermarket" aria-label="Vendor name" />
              {f.vendor_name.trim() && canSaveSupplier && (
                <label className="flex items-center gap-2 text-sm text-sepia">
                  <input type="checkbox" className="accent-maroon" checked={f.saveAsSupplier} onChange={(e) => set('saveAsSupplier', e.target.checked)} />
                  Also save “{f.vendor_name.trim()}” as a supplier for next time
                </label>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="label" htmlFor="ex-method">Payment method</label>
          <select id="ex-method" className="input" value={f.payment_method} onChange={(e) => set('payment_method', e.target.value)}>
            {PAYMENT_METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <div>
          <div className="label">Status</div>
          <div className="flex gap-1.5">
            {(['paid', 'unpaid'] as const).map((st) => (
              <button key={st} type="button"
                onClick={() => setF((s) => ({ ...s, payment_status: st, payment_date: st === 'paid' ? s.payment_date || s.transaction_date : '' }))}
                className={`flex-1 rounded-xl border px-3 py-2 text-sm font-bold ${f.payment_status === st ? (st === 'paid' ? 'border-leaf bg-leaf text-white' : 'border-caramel bg-amber text-espresso') : 'border-latte bg-white text-roast hover:bg-cream'}`}>
                {st === 'paid' ? 'Paid' : 'Not paid yet'}
              </button>
            ))}
          </div>
        </div>
        {f.payment_status === 'paid' && (
          <div>
            <label className="label" htmlFor="ex-paydate">Date paid *</label>
            <input id="ex-paydate" type="date" className="input" value={f.payment_date} onChange={(e) => set('payment_date', e.target.value)} />
          </div>
        )}

        <div className={f.payment_status === 'paid' ? '' : 'sm:col-span-2'}>
          <div className="label">Repeats?</div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-maroon" checked={f.is_recurring} onChange={(e) => set('is_recurring', e.target.checked)} />
              Recurring bill
            </label>
            {f.is_recurring && (
              <select className="input !w-auto" value={f.recurrence_frequency} onChange={(e) => set('recurrence_frequency', e.target.value as Frequency)} aria-label="How often">
                {FREQUENCIES.map((fr) => <option key={fr.value} value={fr.value}>{fr.label}</option>)}
              </select>
            )}
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className="label" htmlFor="ex-desc">Notes</label>
          <textarea id="ex-desc" className="input" rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="Optional details, OR/invoice number…" />
        </div>

        <div className="sm:col-span-2">
          <div className="label">Receipt</div>
          <input ref={fileInput} type="file" accept={RECEIPT_TYPES.join(',') + ',.heic'} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-ghost border border-latte" onClick={() => fileInput.current?.click()}>
              <Paperclip className="h-4 w-4" /> {file || (draft?.receipt_path && !removeExisting) ? 'Replace receipt' : 'Attach photo or PDF'}
            </button>
            {file && <span className="text-sm text-espresso/80">{file.name}</span>}
            {!file && draft?.receipt_path && !removeExisting && (
              <>
                <button type="button" className="btn-ghost" onClick={() => openReceipt(draft.receipt_path!).catch((e) => setError(explainError(e)))}>
                  <Eye className="h-4 w-4" /> View current
                </button>
                <button type="button" className="btn-ghost text-alert" onClick={() => setRemoveExisting(true)}>
                  <Trash2 className="h-4 w-4" /> Remove
                </button>
              </>
            )}
            {removeExisting && <span className="text-sm text-alert">Receipt will be removed when you save.</span>}
          </div>
          <p className="mt-1 text-xs text-sepia">On a phone you can take a photo or pick one from your gallery. Up to 10 MB. Receipts are private to your business.</p>
        </div>

        {error && <p className="sm:col-span-2 rounded-lg bg-alert/10 p-2 text-sm text-alert">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-latte pt-4 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy && <Spinner className="!h-4 !w-4" />} {editing ? 'Save changes' : 'Save expense'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
