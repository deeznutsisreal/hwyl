import { useMemo, useState } from 'react'
import { AlertTriangle, Download, PackagePlus, Search, Upload } from 'lucide-react'
import { formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, parseCsvFile, parseAmount, toCsv } from '../lib/csv'
import { supabase } from '../lib/supabase'
import { emitDataChanged } from '../lib/events'
import { errorMessage } from '../lib/format'
import { useBusiness } from '../business/BusinessProvider'
import { usePerms } from '../lib/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { Modal } from '../components/Modal'
import type { Category, Supplier } from '../accountant/data'
import { ITEM_CATEGORIES, STATUS, categoryLabel, qty, type Item } from './data'
import { ItemForm, MovementForm, MOVE_TITLES, type MoveKind } from './Forms'

const fmtDate = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '–')

export default function StockTab({ items, loading, error, reload, suppliers, categories, onHistory }: {
  items: Item[]; loading: boolean; error: string | null; reload: () => void; suppliers: Supplier[]; categories: Category[]; onHistory: (itemId: string) => void
}) {
  const { can } = usePerms()
  const canEdit = can('inventory.edit')        // Admin: edit items, import
  const canAdd = can('inventory.add')          // Admin + Cafe Manager: new items, purchases
  const canReduce = can('inventory.reduce')    // Admin: counts, waste, adjustments
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [status, setStatus] = useState<'all' | 'attention' | 'expiring' | 'inactive'>('all')
  const [editing, setEditing] = useState<Item | null | 'new'>(null)
  const [move, setMove] = useState<{ item: Item; kind: MoveKind } | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const active = items.filter((i) => i.is_active)
  const attention = active.filter((i) => i.stock_status === 'low' || i.stock_status === 'out_of_stock')
  const expiring = active.filter((i) => i.expiring_soon)
  const noCost = active.filter((i) => i.purchase_price === null && i.current_stock > 0)
  const value = active.reduce((s, i) => s + (i.stock_value ?? 0), 0)

  const shown = useMemo(() => items.filter((i) => {
    if (status === 'inactive' ? i.is_active : !i.is_active) return false
    if (status === 'attention' && !(i.stock_status === 'low' || i.stock_status === 'out_of_stock')) return false
    if (status === 'expiring' && !i.expiring_soon) return false
    if (cat && i.category !== cat) return false
    return !q || i.name.toLowerCase().includes(q.toLowerCase())
  }), [items, q, cat, status])

  function exportCsv() {
    downloadCsv(`hwyl-inventory-${manilaToday()}.csv`, toCsv(
      ['Item', 'Category', 'Unit', 'On hand (recorded)', 'Low-stock alert at', 'Maximum', 'Status', 'Cost per unit', 'Stock value', 'Last count', 'Last purchase', 'Expires', 'Active'],
      items.map((i) => [i.name, categoryLabel(i.category), i.unit, i.current_stock, i.minimum_stock, i.maximum_stock, STATUS[i.stock_status].label, i.purchase_price, i.stock_value, i.last_count_date, i.last_purchase_date, i.expiration_date, i.is_active ? 'yes' : 'no']),
    ))
  }

  if (loading) return <LoadingState label="Checking the shelves…" />
  if (error) return <ErrorState message={/inventory_item_status|schema cache/.test(error) ? 'The inventory tables aren’t installed. Run the database migrations (0004 and 0014) in Supabase.' : error} onRetry={reload} />

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card p-4"><div className="text-xs font-bold uppercase text-sepia">Active items</div><div className="font-display text-2xl text-espresso">{active.length}</div></div>
        <button className="card flex flex-col items-start justify-start p-4 text-left hover:border-caramel" onClick={() => setStatus('attention')}>
          <div className="text-xs font-bold uppercase text-sepia">Low or out</div>
          <div className={`font-display text-2xl ${attention.length ? 'text-alert' : 'text-leaf'}`}>{attention.length}</div>
        </button>
        <div className="card p-4" title="Recorded stock × cost per unit. Items without a cost aren’t valued.">
          <div className="text-xs font-bold uppercase text-sepia">Stock value</div>
          <div className="font-display text-2xl text-espresso">{active.length === 0 ? 'Not enough data' : formatPeso(value)}</div>
          {noCost.length > 0 && <div className="text-[11px] text-sepia">{noCost.length} item{noCost.length === 1 ? '' : 's'} without a cost not included</div>}
        </div>
        <button className="card flex flex-col items-start justify-start p-4 text-left hover:border-caramel" onClick={() => setStatus('expiring')}>
          <div className="text-xs font-bold uppercase text-sepia">Expiring within 7 days</div>
          <div className={`font-display text-2xl ${expiring.length ? 'text-roast' : 'text-espresso'}`}>{expiring.length}</div>
        </button>
      </div>

      {attention.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2 border-amber/60 bg-amber/10 p-3 text-sm text-roast">
          <AlertTriangle className="h-4 w-4" /> <b>Reorder soon:</b> {attention.slice(0, 6).map((i) => `${i.name} (${qty(i.current_stock, i.unit)})`).join(', ')}{attention.length > 6 ? ` and ${attention.length - 6} more` : ''}
        </div>
      )}

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div className="relative min-w-[200px] flex-1">
          <label className="label" htmlFor="inv-q">Search</label>
          <Search className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-sepia" />
          <input id="inv-q" className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item name" />
        </div>
        <div><label className="label" htmlFor="inv-cat">Category</label>
          <select id="inv-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{ITEM_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
        <div><label className="label" htmlFor="inv-st">Show</label>
          <select id="inv-st" className="input" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">All active items</option><option value="attention">Low or out of stock</option><option value="expiring">Expiring soon</option><option value="inactive">Inactive items</option>
          </select></div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn-ghost border border-latte" onClick={exportCsv} disabled={!items.length}><Download className="h-4 w-4" /> Export</button>
          {canEdit && <button className="btn-ghost border border-latte" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" /> Import</button>}
          {canAdd && <button className="btn-primary" onClick={() => setEditing('new')}><PackagePlus className="h-4 w-4" /> Add item</button>}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState title="No stock items yet">Add what you keep on the shelves (beans, milk, cups…) with “Add item”, or import a CSV list. Stock is only what you record here: nothing is assumed.</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState title="Nothing matches">Try a different search or filter.</EmptyState>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-latte text-left text-xs uppercase tracking-wide text-sepia">
                <th className="p-3">Item</th><th className="p-3 text-right">On hand</th><th className="p-3">Status</th><th className="p-3 text-right">Value</th><th className="p-3">Last count</th><th className="p-3">Expires</th><th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className="border-b border-latte/60 align-middle">
                  <td className="p-3">
                    <button className="text-left font-bold text-espresso hover:text-maroon" onClick={() => canEdit && setEditing(i)}>{i.name}</button>
                    <div className="text-xs text-sepia">{categoryLabel(i.category)} · alert at {qty(i.minimum_stock, i.unit)}</div>
                  </td>
                  <td className={`p-3 text-right font-bold tabular-nums ${i.current_stock < 0 ? 'text-alert' : 'text-espresso'}`}>{qty(i.current_stock, i.unit)}</td>
                  <td className="p-3"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS[i.stock_status].cls}`}>{STATUS[i.stock_status].label}</span></td>
                  <td className="p-3 text-right tabular-nums">{i.stock_value === null ? <span className="text-xs text-sepia">no cost set</span> : formatPeso(i.stock_value)}</td>
                  <td className="p-3 text-xs">{i.last_count_date ? fmtDate(i.last_count_date) : <span className="text-sepia">never counted</span>}</td>
                  <td className={`p-3 text-xs ${i.expiring_soon ? 'font-bold text-alert' : ''}`}>{fmtDate(i.expiration_date)}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      {canAdd && <button className="rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast hover:border-caramel" onClick={() => setMove({ item: i, kind: 'purchase' })}>+ Buy</button>}
                      {canReduce && <button className="rounded-lg border border-latte bg-white px-2 py-1 text-xs font-bold text-roast hover:border-caramel" onClick={() => setMove({ item: i, kind: 'count' })}>Count</button>}
                      <select aria-label={`More actions for ${i.name}`} className="rounded-lg border border-latte bg-white px-1 py-1 text-xs font-bold text-roast" value=""
                        onChange={(e) => { const v = e.target.value; if (v === 'edit') setEditing(i); else if (v === 'history') onHistory(i.id); else if (v) setMove({ item: i, kind: v as MoveKind }) }}>
                        <option value="">More…</option>
                        {canReduce && (['waste', 'spoilage', 'usage', 'adjustment', 'return_to_supplier'] as MoveKind[]).map((k) => <option key={k} value={k}>{MOVE_TITLES[k]}</option>)}
                        {canEdit && <option value="edit">Edit item</option>}
                        <option value="history">See history</option>
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-sepia">“On hand” is <b>recorded</b> stock: purchases, counts, waste and other movements you entered{' '}(plus automatic sale deductions only if you switched them on in Settings). Use <b>Count</b> to match it to what’s physically on the shelf.</p>

      <ItemForm open={editing !== null} onClose={() => setEditing(null)} item={editing === 'new' ? null : editing} suppliers={suppliers} />
      <MovementForm open={move !== null} onClose={() => setMove(null)} item={move?.item ?? null} kind={move?.kind ?? 'purchase'} suppliers={suppliers} categories={categories} />
      <ImportItems open={importOpen} onClose={() => setImportOpen(false)} existing={items} />
    </div>
  )
}

/** CSV columns: name, category, unit, minimum_stock, cost, on_hand */
function ImportItems({ open, onClose, existing }: { open: boolean; onClose: () => void; existing: Item[] }) {
  const { business } = useBusiness()
  const [rows, setRows] = useState<{ name: string; category: string; unit: string; min: number; cost: number | null; onHand: number | null; problem?: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const names = new Set(existing.map((i) => i.name.toLowerCase()))
  const cats = new Set(ITEM_CATEGORIES.map((c) => c.value))

  async function pick(file: File) {
    setMsg(null)
    const { rows: raw } = await parseCsvFile(file)
    const seen = new Set<string>()
    setRows(raw.map((r) => {
      const name = (r.name ?? r.item ?? '').trim()
      const category = (r.category ?? 'other').trim().toLowerCase().replace(/\s+/g, '_')
      const unit = (r.unit ?? '').trim()
      const min = parseAmount(r.minimum_stock ?? r.min ?? '0') ?? 0
      const cost = parseAmount(r.cost ?? r.cost_per_unit ?? r.purchase_price ?? '')
      const onHand = parseAmount(r.on_hand ?? r.stock ?? r.quantity ?? '')
      let problem: string | undefined
      if (!name) problem = 'missing name'
      else if (!unit) problem = 'missing unit'
      else if (names.has(name.toLowerCase())) problem = 'already exists (skipped)'
      else if (seen.has(name.toLowerCase())) problem = 'duplicate in file'
      seen.add(name.toLowerCase())
      return { name, category: cats.has(category) ? category : 'other', unit, min, cost, onHand, problem }
    }))
  }
  async function run() {
    setBusy(true); setMsg(null)
    let ok = 0
    try {
      for (const r of rows.filter((x) => !x.problem)) {
        const { data, error } = await supabase.from('inventory_items').insert({ business_id: business.id, name: r.name, category: r.category, unit: r.unit, minimum_stock: r.min, purchase_price: r.cost }).select('id').single()
        if (error) throw error
        if (r.onHand && r.onHand > 0) {
          const { error: e2 } = await supabase.from('inventory_movements').insert({ business_id: business.id, item_id: data.id, movement_type: 'opening', quantity: r.onHand, unit_cost: r.cost, notes: 'Starting stock (CSV import)' })
          if (e2) throw e2
        }
        ok++
      }
      emitDataChanged(); setMsg(`Imported ${ok} item${ok === 1 ? '' : 's'}.`); setRows([])
    } catch (x) { setMsg(`Stopped after ${ok} items: ${errorMessage(x)}`) } finally { setBusy(false) }
  }
  const good = rows.filter((r) => !r.problem).length
  return (
    <Modal open={open} onClose={onClose} title="Import stock items" wide>
      <p className="text-sm text-roast">Upload a CSV with the columns <code>name, category, unit, minimum_stock, cost, on_hand</code>. Only <b>name</b> and <b>unit</b> are required. Items that already exist are skipped, never overwritten.</p>
      <button className="btn-ghost mt-2 border border-latte" onClick={() => downloadCsv('hwyl-inventory-template.csv', toCsv(['name', 'category', 'unit', 'minimum_stock', 'cost', 'on_hand'], [['Fresh milk', 'milk', 'ml', 2000, 0.09, 12000], ['12oz cups', 'cups', 'pc', 100, 3.5, 500]]))}><Download className="h-4 w-4" /> Template</button>
      <input className="mt-3 block text-sm" type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      {rows.length > 0 && (
        <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-latte">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-sepia"><th className="p-2">Name</th><th className="p-2">Category</th><th className="p-2">Unit</th><th className="p-2 text-right">On hand</th><th className="p-2">Check</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-latte/60"><td className="p-2">{r.name}</td><td className="p-2">{categoryLabel(r.category)}</td><td className="p-2">{r.unit}</td><td className="p-2 text-right">{r.onHand ?? '–'}</td><td className={`p-2 text-xs ${r.problem ? 'text-alert' : 'text-leaf'}`}>{r.problem ?? 'ready'}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {msg && <p className="mt-2 text-sm font-bold text-roast" role="status">{msg}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Close</button>
        <button className="btn-primary" disabled={!good || busy} onClick={run}>{busy ? 'Importing…' : `Import ${good} item${good === 1 ? '' : 's'}`}</button>
      </div>
    </Modal>
  )
}
