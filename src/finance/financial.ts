import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'

export interface FinancialSummary {
  from: string; to: string
  sources: { has_sales_history: boolean; loyverse_status: string; expense_count: number }
  sales: { gross_sales: number; discounts: number; refunds: number; net_sales: number; taxes: number; tips: number; transactions: number; refund_count: number; avg_transaction: number | null }
  cogs: { amount: number | null; status: 'complete' | 'partial' | 'missing' | 'no_sales'; coverage_pct: number | null; estimated_lines?: number; estimated_amount?: number }
  expenses: { operating: number; stock_purchases: number; capital: number; total: number; unpaid: number; unpaid_count: number }
  profit: { gross_profit: number | null; operating_profit: number | null; gross_margin_pct: number | null; operating_margin_pct: number | null; estimated: boolean }
  cash: { cash_in: number; tips_included: number; cash_out: number; out_operating: number; out_stock: number; out_capital: number; net_cash_flow: number }
}

/** Load the shared profit engine's summary for a period (and optionally a comparison period). */
export function useFinancialSummary(range: { from: string; to: string }, compare?: { from: string; to: string } | null) {
  const { business } = useBusiness()
  const [data, setData] = useState<{ cur: FinancialSummary; cmp?: FinancialSummary } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const calls = [supabase.rpc('financial_summary', { p_business: business.id, p_from: range.from, p_to: range.to })]
      if (compare) calls.push(supabase.rpc('financial_summary', { p_business: business.id, p_from: compare.from, p_to: compare.to }))
      const res = await Promise.all(calls)
      for (const r of res) if (r.error) throw r.error
      setError(null)
      setData({ cur: res[0].data as FinancialSummary, cmp: res[1]?.data as FinancialSummary | undefined })
    } catch (err) {
      const m = errorMessage(err)
      setError(/financial_summary|schema cache/.test(m) ? 'The profit engine isn’t installed yet. Run 0014_finance_inventory_operations.sql in Supabase.' : m)
    }
  }, [business.id, range.from, range.to, compare?.from, compare?.to]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setData(null); load() }, [load])
  useDataChanged(load)
  return { data, error, reload: load }
}
