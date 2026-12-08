import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage, manilaDayAndTime, manilaToday } from '../lib/format'
import { useBusiness } from '../business/BusinessProvider'
import { useDataChanged } from '../lib/events'

export type SalesFigure =
  | { kind: 'not_connected' }
  | { kind: 'value'; netSales: number; transactions: number }

export interface TopBarStats {
  loading: boolean
  error: string | null
  sales: SalesFigure | null
  expensesToday: { total: number; count: number } | null
  unreadNotifications: number
  /** Month-to-date operating profit from the shared profit engine; null value = not enough data */
  profitMonth: { value: number | null; estimated: boolean; reason: string } | null
  businessStatus: { label: string; open: boolean; source: 'manual' | 'hours' }
}

/** Every number shown in the top bar comes from the database. Nothing is assumed. */
export function useTopBarStats(): TopBarStats & { reload: () => void } {
  const { business, settings } = useBusiness()
  const [state, setState] = useState<Omit<TopBarStats, 'businessStatus'>>({
    loading: true,
    error: null,
    sales: null,
    expensesToday: null,
    unreadNotifications: 0,
    profitMonth: null,
  })
  const [manualStatus, setManualStatus] = useState<string | null>(null)

  const load = useCallback(async () => {
    const today = manilaToday()
    try {
      const [conn, expenses, notes, opStatus] = await Promise.all([
        supabase.from('loyverse_connections').select('status').eq('business_id', business.id).maybeSingle(),
        supabase.from('expenses').select('amount').eq('business_id', business.id).eq('transaction_date', today),
        supabase.from('notification_logs').select('id', { count: 'exact', head: true }).is('read_at', null).is('dismissed_at', null),
        supabase.from('daily_operating_status').select('status').eq('business_id', business.id).eq('status_date', today).maybeSingle(),
      ])
      for (const r of [conn, expenses, notes, opStatus]) if (r.error) throw r.error

      let sales: SalesFigure = { kind: 'not_connected' }
      if (conn.data?.status === 'connected') {
        const receipts = await supabase
          .from('sales_receipts')
          .select('receipt_type, gross_sales, total_discount, cancelled_at')
          .eq('business_id', business.id)
          .eq('business_date', today)
        if (receipts.error) throw receipts.error
        let net = 0
        let tx = 0
        for (const r of receipts.data ?? []) {
          if (r.cancelled_at) continue
          const amount = Number(r.gross_sales) - Number(r.total_discount)
          if (r.receipt_type === 'SALE') {
            net += amount
            tx += 1
          } else {
            net -= amount
          }
        }
        sales = { kind: 'value', netSales: net, transactions: tx }
      }

      // Profit this month so far (the same numbers Ramon shows). Missing engine = no figure, not zero.
      let profitMonth: TopBarStats['profitMonth'] = null
      const fin = await supabase.rpc('financial_summary', { p_business: business.id, p_from: today.slice(0, 8) + '01', p_to: today })
      if (!fin.error && fin.data) {
        const f = fin.data as { profit: { operating_profit: number | null; estimated: boolean }; cogs: { status: string }; sources: { expense_count: number } }
        const reason = f.cogs.status === 'no_sales' ? 'No sales yet this month'
          : f.cogs.status === 'missing' ? 'Items sold have no cost in Loyverse'
          : !f.sources.expense_count ? 'No expenses recorded this month, so profit would look too high'
          : f.profit.estimated ? 'Estimated: some items sold have no cost in Loyverse' : 'Operating profit, month to date'
        const value = f.sources.expense_count ? f.profit.operating_profit : null
        profitMonth = { value: value === null ? null : Number(value), estimated: f.profit.estimated, reason }
      }

      const rows = expenses.data ?? []
      setManualStatus(opStatus.data?.status ?? null)
      setState({
        loading: false,
        error: null,
        sales,
        expensesToday: { total: rows.reduce((s, r) => s + Number(r.amount), 0), count: rows.length },
        unreadNotifications: notes.count ?? 0,
        profitMonth,
      })
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: errorMessage(err) }))
    }
  }, [business.id])

  useDataChanged(load)

  useEffect(() => {
    load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [load])

  // Open/closed: a manual status for today wins; otherwise use configured operating hours.
  let businessStatus: TopBarStats['businessStatus']
  if (manualStatus) {
    const labels: Record<string, string> = { open: 'Open', closed: 'Closed today', limited: 'Limited service' }
    businessStatus = { label: labels[manualStatus] ?? manualStatus, open: manualStatus !== 'closed', source: 'manual' }
  } else {
    const { day, hhmm } = manilaDayAndTime()
    const h = settings.operating_hours?.[day]
    const open = !!h && !h.closed && hhmm >= h.open && hhmm < h.close
    businessStatus = { label: open ? 'Open now' : 'Closed now', open, source: 'hours' }
  }

  return { ...state, businessStatus, reload: load }
}
