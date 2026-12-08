import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Download, Plus, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { ConfirmDialog } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import PeriodPicker, { usePeriod } from '../components/PeriodPicker'
import { addDays } from '../sales/periods'
import { MOVEMENT, qty, toNum, type Item, type Movement, type MovementType } from './data'

const when = (ts: string) => new Date(ts).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/* ---------------- Movement history ---------------- */
export function HistoryTab({ items, itemId, setItemId }: { items: Item[]; itemId: string; setItemId: (v: string) => void }) {
  const { business } = useBusiness()
  const [type, setType] = useState<MovementType | ''>('')
  const [from, setFrom] = useState(addDays(manilaToday(), -29))
  const [to, setTo] = useState(manilaToday())
  const [rows, setRows] = useState<Movement[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    let qy = supabase.from('inventory_movements').select('*, inventory_items(name, unit), suppliers(name)').eq('business_id', business.id)
      .gte('movement_date', new Date(`${from}T00:00:00+08:00`).toISOString()).lt('movement_date', new Date(`${addDays(to, 1)}T00:00:00+08:00`).toISOString())
      .order('movement_date', { ascending: false }).limit(1000)
    if (itemId) qy = qy.eq('item_id', itemId)
    if (type) qy = qy.eq('movement_type', type)
    const { data, error } = await qy
    if (error) { setError(errorMessage(error)); return }
    setError(null); setRows((data ?? []).map((r) => toNum<Movement>(r, ['quantity', 'unit_cost', 'total_cost', 'counted_quantity'])))
  }, [business.id, from, to, itemId, type])
  useEffect(() => { setRows(null); load() }, [load])
  useDataChanged(load)

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div><label className="label" htmlFor="h-item">Item</label>
          <select id="h-item" className="input" value={itemId} onChange={(e) => setItemId(e.target.value)}><option value="">All items</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>
        <div><label className="label" htmlFor="h-type">Type</label>
          <select id="h-type" className="input" value={type} onChange={(e) => setType(e.target.value as MovementType | '')}><option value="">All types</option>{(Object.keys(MOVEMENT) as MovementType[]).map((k) => <option key={k} value={k}>{MOVEMENT[k].label}</option>)}</select></div>
        <div><label className="label" htmlFor="h-from">From</label><input id="h-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="h-to">To</label><input id="h-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
        <button className="btn-ghost ml-auto border border-latte" disabled={!rows?.length} onClick={() => rows && downloadCsv(`hwyl-stock-movements-${from}-to-${to}.csv`, toCsv(
          ['Date', 'Item', 'Type', 'Quantity', 'Unit', 'Counted', 'Cost per unit', 'Total cost', 'Supplier', 'Note'],
          rows.map((r) => [when(r.movement_date), r.inventory_items?.name, MOVEMENT[r.movement_type].label, r.quantity, r.inventory_items?.unit, r.counted_quantity, r.unit_cost, r.total_cost, r.suppliers?.name, r.notes]),
        ))}><Download className="h-4 w-4" /> Export</button>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !rows && <LoadingState />}
      {rows && rows.length === 0 && <EmptyState title="No stock movements in these dates">Purchases, counts, waste and adjustments appear here. History is never edited or deleted.</EmptyState>}
      {rows && rows.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-latte text-left text-xs uppercase tracking-wide text-sepia"><th className="p-3">When</th><th className="p-3">Item</th><th className="p-3">What happened</th><th className="p-3 text-right">Change</th><th className="p-3 text-right">Cost</th><th className="p-3">Note</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-latte/60">
                  <td className="p-3 text-xs text-sepia">{when(r.movement_date)}</td>
                  <td className="p-3 font-bold text-espresso">{r.inventory_items?.name}</td>
                  <td className="p-3">{MOVEMENT[r.movement_type].label}{r.movement_type === 'count' && <span className="text-xs text-sepia"> · counted {qty(r.counted_quantity, r.inventory_items?.unit)}</span>}{r.expense_id && <span className="ml-1 rounded bg-cream px-1 text-[10px] font-bold text-sepia">expense linked</span>}</td>
                  <td className={`p-3 text-right font-bold tabular-nums ${r.quantity > 0 ? 'text-leaf' : r.quantity < 0 ? 'text-alert' : 'text-sepia'}`}>{r.quantity > 0 ? '+' : ''}{qty(r.quantity, r.inventory_items?.unit)}</td>
                  <td className="p-3 text-right tabular-nums">{r.total_cost !== null ? formatPeso(r.total_cost) : '–'}</td>
                  <td className="p-3 text-xs text-roast">{[r.suppliers?.name, r.notes].filter(Boolean).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-sepia">Mistakes are fixed with a new adjustment or count, so the history stays complete.</p>
    </div>
  )
}

/* ---------------- Theoretical usage ---------------- */
interface UsageRow { item_id: string; item_name: string; unit: string; theoretical_qty: number; products_counted: number; purchased_qty: number; recorded_out_qty: number; current_stock: number }

export function UsageTab() {
  const { business } = useBusiness()
  const period = usePeriod('this_week', 'none')
  const { range } = period
  const [rows, setRows] = useState<UsageRow[] | null>(null)
  const [recipes, setRecipes] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [u, r] = await Promise.all([
      supabase.rpc('theoretical_usage', { p_business: business.id, p_from: range.from, p_to: range.to }),
      supabase.from('product_recipes').select('id', { count: 'exact', head: true }).eq('business_id', business.id).eq('is_active', true),
    ])
    if (u.error) { setError(/theoretical_usage|schema cache/.test(u.error.message) ? 'Run 0014_finance_inventory_operations.sql in Supabase to turn on usage tracking.' : errorMessage(u.error)); return }
    setError(null); setRecipes(r.count ?? 0)
    setRows(((u.data ?? []) as Record<string, unknown>[]).map((x) => toNum<UsageRow>(x, ['theoretical_qty', 'products_counted', 'purchased_qty', 'recorded_out_qty', 'current_stock'])))
  }, [business.id, range.from, range.to])
  useEffect(() => { setRows(null); load() }, [load])
  useDataChanged(load)

  return (
    <div className="space-y-4">
      <div className="card bg-cream/50 p-4 text-sm text-roast">
        <b>Theoretical usage</b> is what your recipes say this period’s sales <i>should</i> have used. It’s an estimate shown next to what you actually recorded, and never changes your stock (unless you switch on automatic deduction in Settings). A big gap can mean waste, over-pouring, unrecorded usage or a recipe that needs fixing.
      </div>
      <PeriodPicker {...period} />
      {error && <ErrorState message={error} onRetry={load} />}
      {!error && !rows && <LoadingState />}
      {rows && recipes === 0 && <EmptyState title="No recipes yet">Map each Loyverse product to the ingredients it uses in the <b>Recipes</b> tab, then theoretical usage appears here.</EmptyState>}
      {rows && recipes !== 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-latte text-right text-xs uppercase tracking-wide text-sepia"><th className="p-3 text-left">Item</th><th className="p-3">Sales should have used</th><th className="p-3">Recorded used / wasted</th><th className="p-3">Bought</th><th className="p-3">On hand now (recorded)</th></tr></thead>
            <tbody>
              {rows.filter((r) => r.theoretical_qty || r.recorded_out_qty || r.purchased_qty).map((r) => (
                <tr key={r.item_id} className="border-b border-latte/60 text-right tabular-nums">
                  <td className="p-3 text-left font-bold text-espresso">{r.item_name}<div className="text-xs font-normal text-sepia">{r.products_counted ? `from ${r.products_counted} product${r.products_counted === 1 ? '' : 's'}` : 'not in any recipe sold'}</div></td>
                  <td className="p-3">{qty(r.theoretical_qty, r.unit)}</td>
                  <td className="p-3">{qty(r.recorded_out_qty, r.unit)}</td>
                  <td className="p-3">{qty(r.purchased_qty, r.unit)}</td>
                  <td className={`p-3 ${r.current_stock < 0 ? 'text-alert' : ''}`}>{qty(r.current_stock, r.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.every((r) => !r.theoretical_qty && !r.recorded_out_qty && !r.purchased_qty) && <p className="p-4 text-sm text-sepia">No sales of mapped products and no stock movements in these dates.</p>}
        </div>
      )}
    </div>
  )
}

/* ---------------- Recipes ---------------- */
interface Product { id: string; name: string; variant_name: string | null; price: number | null; product_recipes: { id: string; recipe_ingredients: { id: string; inventory_item_id: string; quantity: number }[] }[] | null }

export function RecipesTab({ items }: { items: Item[] }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [products, setProducts] = useState<Product[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<string>('')
  const [q, setQ] = useState('')
  const [lines, setLines] = useState<{ item: string; qty: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('products').select('id, name, variant_name, price, product_recipes(id, recipe_ingredients(id, inventory_item_id, quantity))')
      .eq('business_id', business.id).is('deleted_at', null).order('name').limit(2000)
    if (error) { setError(errorMessage(error)); return }
    // One recipe per product, so Supabase returns it as a single object (or null), not a list.
    // Normalise to a list so both shapes work.
    type Raw = Omit<Product, 'product_recipes'> & { product_recipes: Product['product_recipes'] | NonNullable<Product['product_recipes']>[number] }
    setError(null)
    setProducts((data as unknown as Raw[]).map((p) => ({
      ...p,
      product_recipes: p.product_recipes == null ? [] : Array.isArray(p.product_recipes) ? p.product_recipes : [p.product_recipes],
    })))
  }, [business.id])
  useEffect(() => { load() }, [load])

  const current = products?.find((p) => p.id === sel)
  useEffect(() => { setMsg(null) }, [sel])
  useEffect(() => {
    const ing = current?.product_recipes?.[0]?.recipe_ingredients ?? []
    setLines(ing.length ? ing.map((i) => ({ item: i.inventory_item_id, qty: String(i.quantity) })) : [{ item: '', qty: '' }])
  }, [sel, products]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (products ?? []).filter((p) => !q || `${p.name} ${p.variant_name ?? ''}`.toLowerCase().includes(q.toLowerCase())), [products, q])
  const label = (p: Product) => p.variant_name ? `${p.name} (${p.variant_name})` : p.name

  async function save() {
    if (!current) return
    setBusy(true); setMsg(null)
    try {
      const clean = lines.filter((l) => l.item && l.qty.trim())
      if (clean.some((l) => !(Number(l.qty) > 0))) throw new Error('Each quantity must be more than 0.')
      if (new Set(clean.map((l) => l.item)).size !== clean.length) throw new Error('Each ingredient can appear only once.')
      const { data: rec, error: e1 } = await supabase.from('product_recipes').upsert({ business_id: business.id, product_id: current.id, is_active: true }, { onConflict: 'product_id' }).select('id').single()
      if (e1) throw e1
      const keep = clean.map((l) => l.item)
      const old = current.product_recipes?.[0]?.recipe_ingredients ?? []
      const drop = old.filter((o) => !keep.includes(o.inventory_item_id)).map((o) => o.id)
      if (drop.length) { const { error } = await supabase.from('recipe_ingredients').delete().in('id', drop); if (error) throw error }
      if (clean.length) {
        const { error } = await supabase.from('recipe_ingredients').upsert(clean.map((l) => ({ business_id: business.id, recipe_id: rec.id, inventory_item_id: l.item, quantity: Number(l.qty) })), { onConflict: 'recipe_id,inventory_item_id' })
        if (error) throw error
      }
      await load(); emitDataChanged(); setMsg('Recipe saved.')
    } catch (x) { setMsg(errorMessage(x)) } finally { setBusy(false) }
  }
  async function clear() {
    const id = current?.product_recipes?.[0]?.id
    setConfirmClear(false)
    if (!id) return
    const { error } = await supabase.from('product_recipes').delete().eq('id', id)
    if (error) setMsg(errorMessage(error)); else { await load(); setMsg('Recipe removed.') }
  }

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!products) return <LoadingState />
  if (products.length === 0) return <EmptyState title="No products yet">Recipes connect your Loyverse menu to stock items. <Link className="font-bold underline" to="/settings">Connect Loyverse</Link> and sync first, then map each drink here.</EmptyState>
  const mapped = products.filter((p) => p.product_recipes?.[0]?.recipe_ingredients?.length).length

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div className="card p-3">
        <input className="input" placeholder="Find a product" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a product" />
        <p className="mt-2 text-xs text-sepia">{mapped} of {products.length} products have a recipe</p>
        <ul className="mt-2 max-h-[520px] overflow-auto">
          {shown.map((p) => {
            const n = p.product_recipes?.[0]?.recipe_ingredients?.length ?? 0
            return (
              <li key={p.id}><button onClick={() => setSel(p.id)} className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm ${sel === p.id ? 'bg-maroon text-cream' : 'hover:bg-cream'}`}>
                <span className="truncate">{label(p)}</span>
                <span className={`ml-2 shrink-0 text-[11px] font-bold ${sel === p.id ? '' : n ? 'text-leaf' : 'text-sepia'}`}>{n ? `${n} ingr.` : 'not set'}</span>
              </button></li>
            )
          })}
        </ul>
      </div>
      <div className="card p-4">
        {!current ? <p className="text-sm text-sepia">Choose a product to set what one serving uses.</p> : (
          <>
            <h3 className="font-display text-lg text-maroon">{label(current)}</h3>
            <p className="text-sm text-sepia">How much of each stock item <b>one</b> sold {label(current)} uses.</p>
            {items.length === 0 && <p className="mt-2 text-sm text-alert">Add stock items in the Stock tab first.</p>}
            <div className="mt-3 space-y-2">
              {lines.map((l, i) => {
                const it = items.find((x) => x.id === l.item)
                return (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <select aria-label="Ingredient" className="input min-w-[200px] flex-1" value={l.item} disabled={!canEdit} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))}>
                      <option value="">Choose an item…</option>{items.filter((x) => x.is_active || x.id === l.item).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                    <input aria-label="Quantity per serving" className="input w-28" type="number" min="0" step="any" value={l.qty} disabled={!canEdit} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                    <span className="w-10 text-sm text-sepia">{it?.unit ?? ''}</span>
                    {canEdit && <button className="rounded-lg p-2 text-sepia hover:bg-cream hover:text-alert" aria-label="Remove ingredient" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>}
                  </div>
                )
              })}
            </div>
            {canEdit && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button className="btn-ghost border border-latte" onClick={() => setLines([...lines, { item: '', qty: '' }])}><Plus className="h-4 w-4" /> Add ingredient</button>
                {current.product_recipes?.[0] && <button className="btn-ghost text-alert" onClick={() => setConfirmClear(true)}>Remove recipe</button>}
                <button className="btn-primary ml-auto" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save recipe'}</button>
              </div>
            )}
            {msg && <p className="mt-2 text-sm font-bold text-roast" role="status">{msg}</p>}
          </>
        )}
      </div>
      <ConfirmDialog open={confirmClear} title="Remove this recipe?" message="Theoretical usage will stop counting this product. Past stock records are not changed." confirmLabel="Remove" onConfirm={clear} onCancel={() => setConfirmClear(false)} />
    </div>
  )
}

/* ---------------- Settings: auto-deduct + Loyverse stock ---------------- */
interface Level { id: string; in_stock: number; synced_at: string; loyverse_store_id: string; products: { name: string; variant_name: string | null } | null; stores: { name: string } | null }

export function InventorySettingsTab() {
  const { business, settings, role, refresh } = useBusiness()
  const isOwnerOrManager = role !== 'staff'
  const on = settings.auto_deduct_inventory
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [levels, setLevels] = useState<Level[] | null>(null)

  useEffect(() => {
    supabase.from('loyverse_inventory_levels').select('id, in_stock, synced_at, loyverse_store_id, products(name, variant_name), stores(name)').eq('business_id', business.id).order('in_stock').limit(500)
      .then(({ data, error }) => { if (error) setErr(errorMessage(error)); else setLevels((data ?? []).map((r) => toNum<Level>(r as Record<string, unknown>, ['in_stock']))) })
  }, [business.id])

  async function toggle(next: boolean) {
    setBusy(true); setErr(null)
    const { error } = await supabase.from('business_settings').update({ auto_deduct_inventory: next }).eq('business_id', business.id)
    setBusy(false); setConfirm(false)
    if (error) setErr(errorMessage(error)); else { await refresh(); emitDataChanged() }
  }

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <h3 className="font-display text-lg text-maroon">Automatic deduction from sales</h3>
        <p className="mt-1 text-sm text-roast">When this is <b>on</b>, each new sale imported from Loyverse subtracts its recipe ingredients from recorded stock (as “Sold (auto-deducted)” movements). Sales from before you switch it on are never touched, and re-syncing a receipt never deducts twice.</p>
        <p className="mt-1 text-sm text-roast">When it’s <b>off</b> (the default), stock only changes when someone records a purchase, count, waste or adjustment. Recipes still show <i>theoretical</i> usage for comparison.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-3 py-1 text-sm font-bold ${on ? 'bg-leaf/15 text-leaf' : 'bg-latte/60 text-roast'}`}>{on ? 'On' : 'Off'}</span>
          {isOwnerOrManager && (on
            ? <button className="btn-ghost border border-latte" disabled={busy} onClick={() => toggle(false)}>Switch off</button>
            : <button className="btn-primary" disabled={busy} onClick={() => setConfirm(true)}>Switch on…</button>)}
        </div>
        {err && <p className="mt-2 text-sm text-alert">{err}</p>}
      </section>

      <section className="card p-4">
        <h3 className="font-display text-lg text-maroon">Stock levels reported by Loyverse</h3>
        <p className="mt-1 text-sm text-sepia">Loyverse’s own count for items it tracks. It isn’t physically verified and may differ from Tess’s recorded stock.</p>
        {!levels && !err && <LoadingState />}
        {levels && levels.length === 0 && <p className="mt-2 text-sm text-sepia">Nothing yet. Turn on “Track stock” for items in Loyverse and sync; they’ll show here.</p>}
        {levels && levels.length > 0 && (
          <div className="mt-2 max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-sepia"><th className="py-2">Product</th><th>Store</th><th className="text-right">In stock (Loyverse)</th><th className="text-right">Synced</th></tr></thead>
              <tbody>{levels.map((l) => (
                <tr key={l.id} className="border-t border-latte/60">
                  <td className="py-1.5">{l.products ? `${l.products.name}${l.products.variant_name ? ` (${l.products.variant_name})` : ''}` : 'Unknown item'}</td>
                  <td className="text-xs text-sepia">{l.stores?.name ?? l.loyverse_store_id}</td>
                  <td className={`text-right tabular-nums ${l.in_stock <= 0 ? 'text-alert' : ''}`}>{qty(l.in_stock)}</td>
                  <td className="text-right text-xs text-sepia">{when(l.synced_at)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog open={confirm} title="Switch on automatic deduction?" confirmLabel="Switch on" busy={busy} onCancel={() => setConfirm(false)} onConfirm={() => toggle(true)}
        message={<div className="space-y-2"><p className="flex gap-2"><AlertTriangle className="h-4 w-4 shrink-0 text-alert" /> From now on, every sale will reduce recorded stock using your recipes.</p><p>Check your recipes first: a wrong recipe will make stock drift. Keep doing physical counts: they correct any difference.</p></div>} />
    </div>
  )
}
