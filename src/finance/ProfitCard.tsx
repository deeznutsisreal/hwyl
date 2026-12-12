import { Link } from 'react-router-dom'
import { Info } from 'lucide-react'
import { formatPeso } from '../lib/format'
import { ErrorState } from '../components/States'
import { useFinancialSummary, type FinancialSummary } from './financial'

function pctChange(now: number | null | undefined, before: number | null | undefined) {
  if (now === null || now === undefined || before === null || before === undefined || before === 0) return null
  return ((now - before) / Math.abs(before)) * 100
}

function Cell({ label, value, sub, help, tone = 'text-espresso', change, estimated }: { label: string; value: string; sub?: string; help: string; tone?: string; change?: number | null; estimated?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-white/70 p-3" title={help}>
      <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-sepia">{label}<Info className="h-3 w-3 opacity-60" aria-label={help} /></div>
      <div className={`mt-0.5 break-words font-display text-xl leading-tight ${tone}`} title={value}>{value}</div>
      <div className="flex flex-wrap gap-x-2 text-[11px] leading-snug text-sepia">
        {estimated && <span className="rounded bg-amber/20 px-1 font-bold text-roast">estimated</span>}
        {sub && <span>{sub}</span>}
        {change !== null && change !== undefined && <span className={`font-bold ${change >= 0 ? 'text-leaf' : 'text-alert'}`}>{change >= 0 ? '+' : ''}{change.toFixed(1)}%</span>}
      </div>
    </div>
  )
}

/** Sales → profit for the selected period, from the shared profit engine (same numbers as Ramon's dashboard). */
export default function ProfitCard({ range, compare, title = 'Profit for this period' }: { range: { from: string; to: string }; compare?: { from: string; to: string } | null; title?: string }) {
  const { data, error } = useFinancialSummary(range, compare)
  if (error) return <ErrorState message={error} />
  if (!data) return <div className="card h-28 animate-pulse bg-cream/60" />
  const f: FinancialSummary = data.cur
  const c = data.cmp
  const nd = 'Not enough data'
  const noSales = f.cogs.status === 'no_sales'
  const est = f.cogs.estimated_lines ?? 0
  const cogsMsg = est > 0 && f.cogs.status !== 'missing' ? `Includes estimated costs for ${est} item${est === 1 ? '' : 's'} sold` : f.cogs.status === 'missing' ? 'Item costs not set in Loyverse' : f.cogs.status === 'partial' ? `Costs known for ${f.cogs.coverage_pct}% of items` : noSales ? 'No sales in this period' : 'From Loyverse item costs'

  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-lg text-maroon">{title}</h3>
        <Link to="/overview" className="text-xs font-bold text-sepia hover:text-maroon">Full picture with Ramon →</Link>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Cell label="Net sales" value={formatPeso(f.sales.net_sales)} help="Gross sales − discounts − refunds (Loyverse)" change={pctChange(f.sales.net_sales, c?.sales.net_sales)} />
        <Cell label="Cost of goods" value={f.cogs.amount === null ? nd : formatPeso(f.cogs.amount)} sub={cogsMsg} help="Cost of the items sold, recorded by Loyverse at the time of each sale" />
        <Cell label="Gross profit" value={f.profit.gross_profit === null ? nd : formatPeso(f.profit.gross_profit)} estimated={f.profit.estimated && f.profit.gross_profit !== null} sub={f.profit.gross_margin_pct !== null ? `${f.profit.gross_margin_pct}% margin` : undefined}
          help="Net sales − cost of goods" change={pctChange(f.profit.gross_profit, c?.profit.gross_profit)} />
        <Cell label="Expenses" value={formatPeso(f.expenses.operating)} sub={f.expenses.total !== f.expenses.operating ? `+ ${formatPeso(f.expenses.stock_purchases + f.expenses.capital)} stock/equipment` : f.sources.expense_count ? undefined : 'none recorded'}
          help="Operating expenses dated in this period (Lito’s records). Stock purchases and equipment are listed separately: their cost is counted in COGS or as an asset, not twice." change={pctChange(f.expenses.operating, c?.expenses.operating)} />
        <Cell label="Operating profit" value={f.profit.operating_profit === null ? nd : formatPeso(f.profit.operating_profit)} estimated={f.profit.estimated && f.profit.operating_profit !== null}
          tone={f.profit.operating_profit === null ? 'text-sepia' : f.profit.operating_profit >= 0 ? 'text-leaf' : 'text-alert'}
          help="Gross profit − operating expenses" change={pctChange(f.profit.operating_profit, c?.profit.operating_profit)} />
        <Cell label="Profit margin" value={f.profit.operating_margin_pct === null ? nd : `${f.profit.operating_margin_pct}%`} help="Operating profit ÷ net sales" />
      </div>
      {(f.profit.estimated || f.cogs.status === 'missing' || !f.sources.expense_count) && !noSales && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-sepia">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {f.cogs.status === 'missing' && 'Profit needs item costs: add a cost to each item in Loyverse. '}
          {f.profit.estimated && 'Profit is estimated because some items sold have no cost in Loyverse. '}
          {!f.sources.expense_count && 'No expenses recorded for these dates, so profit may look higher than it is. '}
        </p>
      )}
    </section>
  )
}
