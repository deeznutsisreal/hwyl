import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Download } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { useDataChanged } from '../lib/events'
import { ErrorState, LoadingState } from '../components/States'
import type { Range } from './periods'

interface Receipt {
  id: string; receipt_number: string; receipt_type: 'SALE' | 'REFUND'; refund_for: string | null; receipt_date: string; cancelled_at: string | null
  gross_sales: number; total_discount: number; total_tax: number; tip: number; total_money: number; dining_option: string | null
  sales_line_items: { line_index: number; item_name: string; variant_name: string | null; quantity: number; total_money: number }[]
  sales_payments: { name: string | null; amount: number }[]
}

const PAGE = 50
const time = (iso: string) => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Transaction history for the selected period, newest first. */
export default function Transactions({ range }: { range: Range }) {
  const { business } = useBusiness()
  const [rows, setRows] = useState<Receipt[] | null>(null)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error, count } = await supabase.from('sales_receipts')
      .select('id, receipt_number, receipt_type, refund_for, receipt_date, cancelled_at, gross_sales, total_discount, total_tax, tip, total_money, dining_option, sales_line_items(line_index, item_name, variant_name, quantity, total_money), sales_payments(name, amount)', { count: 'exact' })
      .eq('business_id', business.id).gte('business_date', range.from).lte('business_date', range.to)
      .order('receipt_date', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) return setError(errorMessage(error))
    setError(null); setRows(data as unknown as Receipt[]); setCount(count ?? 0)
  }, [business.id, range.from, range.to, page])
  useEffect(() => { setPage(0) }, [range.from, range.to])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  async function exportCsv() {
    const { data, error } = await supabase.from('sales_receipts')
      .select('receipt_number, receipt_type, refund_for, receipt_date, cancelled_at, gross_sales, total_discount, total_tax, tip, total_money, dining_option, sales_payments(name, amount)')
      .eq('business_id', business.id).gte('business_date', range.from).lte('business_date', range.to).order('receipt_date').limit(20000)
    if (error) return setError(errorMessage(error))
    downloadCsv(`HWYL transactions ${range.from} to ${range.to}.csv`, toCsv(
      ['Receipt', 'Type', 'Refund for', 'Date & time (Manila)', 'Cancelled', 'Gross', 'Discount', 'Tax', 'Tip', 'Total charged', 'Dining option', 'Payment'],
      (data as unknown as Receipt[]).map((r) => [r.receipt_number, r.receipt_type, r.refund_for ?? '', time(r.receipt_date), r.cancelled_at ? 'yes' : '',
        r.gross_sales, r.total_discount, r.total_tax, r.tip, r.total_money, r.dining_option ?? '', r.sales_payments.map((p) => p.name).join(' + ')]),
    ))
  }

  const pages = Math.max(1, Math.ceil(count / PAGE))
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-latte p-4">
        <h3 className="mr-auto font-display text-lg text-maroon">Transaction history <span className="text-sm text-sepia">({count.toLocaleString('en-PH')})</span></h3>
        <button className="btn-ghost border border-latte" onClick={exportCsv} disabled={!count}><Download className="h-4 w-4" /> CSV</button>
      </div>
      {error && <div className="p-4"><ErrorState message={error} onRetry={load} /></div>}
      {!rows && !error && <LoadingState />}
      {rows && (
        <ul className="divide-y divide-latte">
          {rows.map((r) => {
            const isOpen = open === r.id
            const net = r.gross_sales - r.total_discount
            return (
              <li key={r.id} className={r.cancelled_at ? 'opacity-50' : ''}>
                <button className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-cream/40 sm:gap-3 sm:px-4" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
                  {isOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-sepia" /> : <ChevronRight className="h-4 w-4 shrink-0 text-sepia" />}
                  <span className="shrink-0 text-sepia sm:w-28">{time(r.receipt_date)}</span>
                  <span className="hidden w-20 shrink-0 font-mono text-xs sm:inline">#{r.receipt_number}</span>
                  {r.receipt_type === 'REFUND' && <span className="rounded-full bg-alert/15 px-2 py-0.5 text-[11px] font-bold text-alert">Refund</span>}
                  {r.cancelled_at && <span className="rounded-full bg-latte px-2 py-0.5 text-[11px] font-bold text-sepia">Cancelled</span>}
                  <span className="line-clamp-2 min-w-0 flex-1 break-words text-espresso/80 sm:line-clamp-1">{r.sales_line_items.sort((a, b) => a.line_index - b.line_index).map((l) => `${l.quantity}× ${l.item_name}`).join(', ')}</span>
                  <span className={`shrink-0 font-bold tabular-nums ${r.receipt_type === 'REFUND' ? 'text-alert' : ''}`}>{r.receipt_type === 'REFUND' ? '−' : ''}{formatPeso(net)}</span>
                </button>
                {isOpen && (
                  <div className="bg-cream/40 px-4 py-3 text-xs sm:px-12">
                    <div className="mb-1 font-mono text-sepia sm:hidden">Receipt #{r.receipt_number}</div>
                    <table className="w-full max-w-lg">
                      <tbody>
                        {r.sales_line_items.map((l) => <tr key={l.line_index}><td className="py-0.5">{l.quantity}× {l.item_name}{l.variant_name ? ` (${l.variant_name})` : ''}</td><td className="text-right tabular-nums">{formatPeso(l.total_money)}</td></tr>)}
                        {r.total_discount > 0 && <tr className="text-sepia"><td>Discounts</td><td className="text-right">−{formatPeso(r.total_discount)}</td></tr>}
                        {r.total_tax > 0 && <tr className="text-sepia"><td>Tax</td><td className="text-right">{formatPeso(r.total_tax)}</td></tr>}
                        {r.tip > 0 && <tr className="text-sepia"><td>Tip</td><td className="text-right">{formatPeso(r.tip)}</td></tr>}
                        <tr className="font-bold"><td className="pt-1">Paid ({r.sales_payments.map((p) => p.name).join(' + ') || '—'})</td><td className="pt-1 text-right">{formatPeso(r.total_money)}</td></tr>
                      </tbody>
                    </table>
                    {r.refund_for && <p className="mt-1 text-sepia">Refund for receipt #{r.refund_for}</p>}
                  </div>
                )}
              </li>
            )
          })}
          {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-sepia">No receipts in this period.</li>}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-latte px-4 py-2">
          <button className="btn-ghost !py-1 text-xs" disabled={page === 0} onClick={() => setPage(page - 1)}>← Newer</button>
          <span className="text-xs text-sepia">Page {page + 1} of {pages}</span>
          <button className="btn-ghost !py-1 text-xs" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Older →</button>
        </div>
      )}
    </section>
  )
}
