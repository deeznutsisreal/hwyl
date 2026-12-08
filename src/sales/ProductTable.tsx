import { useMemo, useState } from 'react'
import { ArrowDownUp, Download, Search } from 'lucide-react'
import { formatPeso } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import type { Range } from './periods'

export interface ProductRow {
  product_key: string; product_id: string | null; item_name: string; variant_name: string | null; category_name: string
  qty_sold: number; qty_refunded: number; gross_sales: number; discounts: number; refunds: number; net_sales: number; cogs: number; receipts: number
}

type View = 'best' | 'least' | 'all'
type SortKey = 'net_sales' | 'qty' | 'margin'

/** Product performance: best and least sellers, with cost and margin where Loyverse has item costs. */
export default function ProductTable({ rows, range, netTotal }: { rows: ProductRow[]; range: Range; netTotal: number }) {
  const [view, setView] = useState<View>('best')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortKey>('net_sales')

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const base = rows.filter((r) => !needle || `${r.item_name} ${r.variant_name ?? ''} ${r.category_name}`.toLowerCase().includes(needle))
    const margin = (r: ProductRow) => (r.cogs > 0 && r.net_sales > 0 ? (r.net_sales - r.cogs) / r.net_sales : -1)
    const key = (r: ProductRow) => (sort === 'qty' ? r.qty_sold - r.qty_refunded : sort === 'margin' ? margin(r) : r.net_sales)
    const sorted = [...base].sort((a, b) => key(b) - key(a))
    if (view === 'best') return sorted.slice(0, 10)
    if (view === 'least') return sorted.filter((r) => r.qty_sold > 0).reverse().slice(0, 10)
    return sorted
  }, [rows, view, q, sort])

  function exportCsv() {
    downloadCsv(`HWYL product performance ${range.from} to ${range.to}.csv`, toCsv(
      ['Product', 'Variant', 'Category', 'Qty sold', 'Qty refunded', 'Gross sales', 'Discounts', 'Refunds', 'Net sales', 'Share of net', 'Cost of goods', 'Gross margin %', 'Receipts'],
      rows.slice().sort((a, b) => b.net_sales - a.net_sales).map((r) => [
        r.item_name, r.variant_name ?? '', r.category_name, r.qty_sold, r.qty_refunded, r.gross_sales.toFixed(2), r.discounts.toFixed(2), r.refunds.toFixed(2),
        r.net_sales.toFixed(2), netTotal ? ((r.net_sales / netTotal) * 100).toFixed(1) + '%' : '', r.cogs > 0 ? r.cogs.toFixed(2) : '',
        r.cogs > 0 && r.net_sales > 0 ? (((r.net_sales - r.cogs) / r.net_sales) * 100).toFixed(1) + '%' : '', r.receipts,
      ]),
    ))
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-latte p-4">
        <h3 className="mr-auto font-display text-lg text-maroon">Product performance</h3>
        <div className="flex rounded-xl border border-latte bg-white p-0.5">
          {([['best', 'Best sellers'], ['least', 'Least sellers'], ['all', `All (${rows.length})`]] as const).map(([v, l]) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${view === v ? 'bg-maroon text-cream' : 'text-roast'}`}>{l}</button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-sepia/60" />
          <input className="input !w-48 !pl-9" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
        </div>
        <select className="input !w-auto" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Rank by">
          <option value="net_sales">Rank by net sales</option>
          <option value="qty">Rank by quantity</option>
          <option value="margin">Rank by margin</option>
        </select>
        <button className="btn-ghost border border-latte" onClick={exportCsv}><Download className="h-4 w-4" /> CSV</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-cream/60 text-left text-xs uppercase tracking-wide text-sepia">
            <tr><th className="px-4 py-2">#</th><th>Product</th><th>Category</th><th className="text-right">Qty</th><th className="text-right">Net sales</th><th className="text-right">Share</th><th className="text-right">Cost of goods</th><th className="px-4 text-right">Margin</th></tr>
          </thead>
          <tbody className="divide-y divide-latte">
            {list.map((r, i) => {
              const share = netTotal ? (r.net_sales / netTotal) * 100 : 0
              const margin = r.cogs > 0 && r.net_sales > 0 ? ((r.net_sales - r.cogs) / r.net_sales) * 100 : null
              return (
                <tr key={r.product_key} className="hover:bg-cream/40">
                  <td className="px-4 py-2 text-sepia">{i + 1}</td>
                  <td className="py-2"><span className="font-bold text-espresso">{r.item_name}</span>{r.variant_name && <span className="text-sepia"> · {r.variant_name}</span>}</td>
                  <td className="text-sepia">{r.category_name}</td>
                  <td className="text-right tabular-nums">{(r.qty_sold - r.qty_refunded).toLocaleString('en-PH')}{r.qty_refunded > 0 && <span className="text-xs text-sepia"> ({r.qty_refunded} refunded)</span>}</td>
                  <td className="text-right font-bold tabular-nums">{formatPeso(r.net_sales)}</td>
                  <td className="text-right">
                    <div className="ml-auto flex w-24 items-center justify-end gap-2"><div className="h-1.5 flex-1 rounded-full bg-latte/60"><div className="h-full rounded-full bg-maroon/80" style={{ width: `${Math.max(0, Math.min(100, share))}%` }} /></div><span className="w-10 text-xs tabular-nums">{share.toFixed(1)}%</span></div>
                  </td>
                  <td className="text-right tabular-nums text-sepia">{r.cogs > 0 ? formatPeso(r.cogs) : <span title="No cost set for this item in Loyverse">—</span>}</td>
                  <td className="px-4 text-right tabular-nums">{margin === null ? <span className="text-sepia">—</span> : `${margin.toFixed(0)}%`}</td>
                </tr>
              )
            })}
            {list.length === 0 && <tr><td colSpan={8} className="px-4 py-6 text-center text-sepia">No matching products.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-1 border-t border-latte px-4 py-2 text-[11px] text-sepia"><ArrowDownUp className="h-3 w-3" /> Net sales after discounts and refunds. Cost of goods uses the item cost Loyverse recorded at the time of each sale.</p>
    </section>
  )
}
