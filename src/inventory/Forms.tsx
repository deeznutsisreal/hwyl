import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { emitDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { Modal } from '../components/Modal'
import { PAYMENT_METHODS, type Category, type Supplier } from '../accountant/data'
import { ITEM_CATEGORIES, qty, type Item } from './data'

const n = (s: string) => (s.trim() === '' ? null : Number(s))

export function ItemForm({ open, onClose, item, suppliers }: { open: boolean; onClose: () => void; item: Item | null; suppliers: Supplier[] }) {
  const { business, settings } = useBusiness()
  const units = settings.inventory_units?.length ? settings.inventory_units : ['g', 'kg', 'ml', 'L', 'pc']
  const blank = { name: '', category: 'other', unit: units[0], minimum_stock: '0', maximum_stock: '', purchase_price: '', supplier_id: '', expiration_date: '', notes: '', opening: '', is_active: true }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setF(item ? {
      name: item.name, category: item.category, unit: item.unit, minimum_stock: String(item.minimum_stock), maximum_stock: item.maximum_stock?.toString() ?? '',
      purchase_price: item.purchase_price?.toString() ?? '', supplier_id: item.supplier_id ?? '', expiration_date: item.expiration_date ?? '', notes: item.notes ?? '', opening: '', is_active: item.is_active,
    } : blank)
  }, [open, item]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const row = {
        business_id: business.id, name: f.name.trim(), category: f.category, unit: f.unit,
        minimum_stock: n(f.minimum_stock) ?? 0, maximum_stock: n(f.maximum_stock), purchase_price: n(f.purchase_price),
        supplier_id: f.supplier_id || null, expiration_date: f.expiration_date || null, notes: f.notes.trim() || null, is_active: f.is_active,
      }
      if (!row.name) throw new Error('Give the item a name.')
      if (row.maximum_stock !== null && row.maximum_stock < row.minimum_stock) throw new Error('Maximum stock must be at least the minimum.')
      if (item) {
        const { error } = await supabase.from('inventory_items').update(row).eq('id', item.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase.from('inventory_items').insert(row).select('id').single()
        if (error) throw error
        const open0 = n(f.opening)
        if (open0 && open0 > 0) {
          const { error: e2 } = await supabase.from('inventory_movements').insert({ business_id: business.id, item_id: data.id, movement_type: 'opening', quantity: open0, unit_cost: row.purchase_price, notes: 'Starting stock' })
          if (e2) throw e2
        }
      }
      emitDataChanged(); onClose()
    } catch (x) {
      const m = errorMessage(x)
      setErr(/uq_inventory_items_name|duplicate/.test(m) ? 'An item with this name already exists.' : m)
    } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title={item ? `Edit ${item.name}` : 'Add a stock item'}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label" htmlFor="it-name">Name</label><input id="it-name" className="input" value={f.name} onChange={set('name')} placeholder="e.g. Fresh milk" required /></div>
        <div><label className="label" htmlFor="it-cat">Category</label><select id="it-cat" className="input" value={f.category} onChange={set('category')}>{ITEM_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
        <div><label className="label" htmlFor="it-unit">Unit</label><select id="it-unit" className="input" value={f.unit} onChange={set('unit')}>{[...new Set([...units, f.unit])].map((u) => <option key={u}>{u}</option>)}</select></div>
        <div><label className="label" htmlFor="it-min">Low-stock alert at</label><input id="it-min" className="input" type="number" min="0" step="any" value={f.minimum_stock} onChange={set('minimum_stock')} /></div>
        <div><label className="label" htmlFor="it-max">Maximum (optional)</label><input id="it-max" className="input" type="number" min="0" step="any" value={f.maximum_stock} onChange={set('maximum_stock')} /></div>
        <div><label className="label" htmlFor="it-cost">Cost per {f.unit} (₱)</label><input id="it-cost" className="input" type="number" min="0" step="any" value={f.purchase_price} onChange={set('purchase_price')} placeholder="Leave blank if unknown" /></div>
        <div><label className="label" htmlFor="it-sup">Usual supplier</label><select id="it-sup" className="input" value={f.supplier_id} onChange={set('supplier_id')}><option value="">None</option>{suppliers.filter((s) => s.is_active || s.id === f.supplier_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label" htmlFor="it-exp">Expires on (optional)</label><input id="it-exp" className="input" type="date" value={f.expiration_date} onChange={set('expiration_date')} /></div>
        {!item && <div><label className="label" htmlFor="it-open">Stock on hand now (optional)</label><input id="it-open" className="input" type="number" min="0" step="any" value={f.opening} onChange={set('opening')} placeholder={`in ${f.unit}`} /></div>}
        {item && <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} /> Active (uncheck to hide an item you no longer stock)</label>}
        <div className="sm:col-span-2"><label className="label" htmlFor="it-notes">Notes</label><textarea id="it-notes" className="input" rows={2} value={f.notes} onChange={set('notes')} /></div>
        {err && <p className="text-sm text-alert sm:col-span-2" role="alert">{err}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button>
        </div>
      </form>
    </Modal>
  )
}

export type MoveKind = 'purchase' | 'count' | 'waste' | 'spoilage' | 'adjustment' | 'usage' | 'return_to_supplier'
export const MOVE_TITLES: Record<MoveKind, string> = {
  purchase: 'Record a purchase', count: 'Record a physical count', waste: 'Record waste', spoilage: 'Record spoilage',
  adjustment: 'Adjust stock', usage: 'Record usage', return_to_supplier: 'Return to supplier',
}

export function MovementForm({ open, onClose, item, kind, suppliers, categories }: {
  open: boolean; onClose: () => void; item: Item | null; kind: MoveKind; suppliers: Supplier[]; categories: Category[]
}) {
  const { business } = useBusiness()
  const stockCats = categories.filter((c) => c.pl_class === 'cogs_purchase' && c.is_active)
  const [f, setF] = useState({ quantity: '', direction: 'add', unit_cost: '', date: manilaToday(), supplier_id: '', notes: '', expense: true, category: '', paid: true, method: 'cash' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!open || !item) return
    setErr(null)
    setF({ quantity: '', direction: 'add', unit_cost: item.purchase_price?.toString() ?? '', date: manilaToday(), supplier_id: item.supplier_id ?? '', notes: '', expense: true, category: stockCats[0]?.id ?? '', paid: true, method: 'cash' })
  }, [open, item, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!item) return null
  const category = f.category || stockCats[0]?.id || ''
  const q = n(f.quantity)
  const cost = n(f.unit_cost)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!item) return
    setBusy(true); setErr(null)
    try {
      if (q === null || Number.isNaN(q)) throw new Error('Enter a quantity.')
      if (kind === 'purchase') {
        const { error } = await supabase.rpc('record_inventory_purchase', {
          p_item: item.id, p_quantity: q, p_unit_cost: cost, p_date: f.date, p_supplier: f.supplier_id || null, p_note: f.notes.trim() || null,
          p_create_expense: f.expense, p_expense_category: f.expense ? category || null : null, p_payment_method: f.method, p_paid: f.paid,
        })
        if (error) throw error
      } else if (kind === 'count') {
        if (q < 0) throw new Error('A count can’t be negative.')
        const { error } = await supabase.rpc('record_stock_count', { p_item: item.id, p_counted: q, p_note: f.notes.trim() || null, p_when: f.date === manilaToday() ? new Date().toISOString() : new Date(`${f.date}T20:00:00+08:00`).toISOString() })
        if (error) throw error
      } else {
        if (q <= 0) throw new Error('Enter an amount more than 0.')
        const signed = kind === 'adjustment' ? (f.direction === 'add' ? q : -q) : -q
        if (kind === 'adjustment' && !f.notes.trim()) throw new Error('Say why you’re adjusting (e.g. “found an extra box”).')
        const { error } = await supabase.from('inventory_movements').insert({
          business_id: business.id, item_id: item.id, movement_type: kind, quantity: signed, unit_cost: item.purchase_price,
          supplier_id: kind === 'return_to_supplier' ? f.supplier_id || null : null,
          movement_date: new Date(`${f.date}T12:00:00+08:00`).toISOString(), notes: f.notes.trim() || null,
        })
        if (error) throw error
      }
      emitDataChanged(); onClose()
    } catch (x) { setErr(errorMessage(x)) } finally { setBusy(false) }
  }

  const after = q === null ? null : kind === 'count' ? q : kind === 'purchase' ? item.current_stock + q : kind === 'adjustment' ? item.current_stock + (f.direction === 'add' ? q : -q) : item.current_stock - q

  return (
    <Modal open={open} onClose={onClose} title={`${MOVE_TITLES[kind]}: ${item.name}`}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-xl bg-cream/70 p-3 text-sm text-roast sm:col-span-2">
          On hand now (recorded): <b>{qty(item.current_stock, item.unit)}</b>
          {after !== null && !Number.isNaN(after) && <> → after this: <b className={after < 0 ? 'text-alert' : ''}>{qty(after, item.unit)}</b></>}
          {kind === 'count' && <span className="mt-1 block text-xs">Count what’s physically on the shelf. HWYL records the difference so the books match reality.</span>}
        </p>
        {kind === 'adjustment' && (
          <div><label className="label" htmlFor="mv-dir">Direction</label>
            <select id="mv-dir" className="input" value={f.direction} onChange={set('direction')}><option value="add">Add to stock</option><option value="remove">Remove from stock</option></select></div>
        )}
        <div><label className="label" htmlFor="mv-q">{kind === 'count' ? 'Counted quantity' : 'Quantity'} ({item.unit})</label>
          <input id="mv-q" className="input" type="number" min="0" step="any" value={f.quantity} onChange={set('quantity')} required autoFocus /></div>
        <div><label className="label" htmlFor="mv-date">Date</label><input id="mv-date" className="input" type="date" max={manilaToday()} value={f.date} onChange={set('date')} required /></div>
        {kind === 'purchase' && (
          <>
            <div><label className="label" htmlFor="mv-cost">Cost per {item.unit} (₱)</label><input id="mv-cost" className="input" type="number" min="0" step="any" value={f.unit_cost} onChange={set('unit_cost')} /></div>
            <div><label className="label" htmlFor="mv-sup">Supplier</label><select id="mv-sup" className="input" value={f.supplier_id} onChange={set('supplier_id')}><option value="">None</option>{suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <p className="text-sm text-roast sm:col-span-2">Total: <b>{q !== null && cost !== null ? formatPeso(q * cost) : 'enter quantity and cost'}</b></p>
            <label className="flex items-start gap-2 rounded-xl border border-latte p-3 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-0.5" checked={f.expense} onChange={(e) => setF({ ...f, expense: e.target.checked })} />
              <span><b>Also record this as an expense</b> in Lito’s books (as a stock purchase: it’s cash out, but not counted again in profit). Untick if Lito already recorded the bill.</span>
            </label>
            {f.expense && (
              <>
                <div><label className="label" htmlFor="mv-cat">Expense category</label>
                  <select id="mv-cat" className="input" value={category} onChange={set('category')} required>
                    <option value="">{stockCats.length ? 'Choose…' : 'No stock-purchase categories'}</option>
                    {stockCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>
                <div><label className="label" htmlFor="mv-pay">Paid with</label>
                  <select id="mv-pay" className="input" value={f.method} onChange={set('method')}>{PAYMENT_METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Already paid</label>
              </>
            )}
          </>
        )}
        {kind === 'return_to_supplier' && (
          <div><label className="label" htmlFor="mv-rsup">Supplier</label><select id="mv-rsup" className="input" value={f.supplier_id} onChange={set('supplier_id')}><option value="">None</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        )}
        <div className="sm:col-span-2"><label className="label" htmlFor="mv-notes">{kind === 'adjustment' ? 'Reason' : 'Note (optional)'}</label><input id="mv-notes" className="input" value={f.notes} onChange={set('notes')} /></div>
        {err && <p className="text-sm text-alert sm:col-span-2" role="alert">{err}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}
