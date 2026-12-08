import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { manilaToday } from '../lib/format'
import { useBusiness } from '../business/BusinessProvider'
import type { CharacterKey } from '../lib/characters'
import { useDataChanged } from '../lib/events'

export type StatusLevel = 'ok' | 'info' | 'warning' | 'alert'

export interface CharacterStatus {
  level: StatusLevel
  message: string
  count?: number
}

const ALL_KEYS: CharacterKey[] = ['sales', 'accountant', 'gm', 'inventory', 'operations', 'assistant']

/**
 * Works out each character's status from real database records.
 * Any query that fails shows as "Couldn't check" rather than a guess.
 */
export function useCharacterStatus() {
  const { business } = useBusiness()
  const [status, setStatus] = useState<Partial<Record<CharacterKey, CharacterStatus>>>({})
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const today = manilaToday()
    const bid = business.id
    const [conn, lastSync, unpaid, expenseCount, lowStock, incidents, opsPending, tasksDue, unread] = await Promise.all([
      supabase.from('loyverse_connections').select('status').eq('business_id', bid).maybeSingle(),
      supabase.from('loyverse_sync_logs').select('status').eq('business_id', bid).order('started_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('payment_status', 'unpaid'),
      supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('business_id', bid),
      supabase.from('inventory_item_status').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('is_active', true).in('stock_status', ['low', 'out_of_stock']),
      supabase.from('operational_incidents').select('id', { count: 'exact', head: true }).eq('business_id', bid).neq('status', 'resolved'),
      supabase.from('operational_tasks').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('task_date', today).eq('status', 'pending'),
      supabase.from('task_occurrences').select('id', { count: 'exact', head: true }).eq('status', 'pending').lte('active_date', today),
      supabase.from('notification_logs').select('id', { count: 'exact', head: true }).is('read_at', null).is('dismissed_at', null),
    ])
    const failed = (r: { error: unknown }) => Boolean(r.error)
    const unknown: CharacterStatus = { level: 'info', message: "Couldn't check right now" }
    const s: Partial<Record<CharacterKey, CharacterStatus>> = {}

    // Sales Manager
    if (failed(conn)) s.sales = unknown
    else if (conn.data?.status !== 'connected') s.sales = { level: 'warning', message: 'Loyverse is not connected yet' }
    else if (!failed(lastSync) && lastSync.data?.status === 'failed') s.sales = { level: 'alert', message: 'The last Loyverse sync failed' }
    else s.sales = { level: 'ok', message: 'Sales are syncing from Loyverse' }

    // Accountant
    if (failed(unpaid) || failed(expenseCount)) s.accountant = unknown
    else if ((unpaid.count ?? 0) > 0) s.accountant = { level: 'warning', message: `${unpaid.count} unpaid expense${unpaid.count === 1 ? '' : 's'}`, count: unpaid.count ?? 0 }
    else if ((expenseCount.count ?? 0) === 0) s.accountant = { level: 'info', message: 'No expenses recorded yet' }
    else s.accountant = { level: 'ok', message: 'All recorded expenses are paid' }

    // General Manager: needs both sales and costs to judge profit
    const hasSales = conn.data?.status === 'connected'
    const hasExpenses = (expenseCount.count ?? 0) > 0
    s.gm = hasSales && hasExpenses
      ? { level: 'ok', message: 'Ready to report on profit' }
      : { level: 'info', message: `Needs ${!hasSales && !hasExpenses ? 'sales and expense' : !hasSales ? 'sales' : 'expense'} data to judge profit` }

    // Inventory Manager
    if (failed(lowStock)) s.inventory = unknown
    else if ((lowStock.count ?? 0) > 0) s.inventory = { level: 'alert', message: `${lowStock.count} item${lowStock.count === 1 ? '' : 's'} low or out of stock`, count: lowStock.count ?? 0 }
    else s.inventory = { level: 'ok', message: 'No low-stock items' }

    // Operations Manager
    if (failed(incidents) || failed(opsPending)) s.operations = unknown
    else if ((incidents.count ?? 0) > 0) s.operations = { level: 'alert', message: `${incidents.count} open incident${incidents.count === 1 ? '' : 's'}`, count: incidents.count ?? 0 }
    else if ((opsPending.count ?? 0) > 0) s.operations = { level: 'warning', message: `${opsPending.count} checklist task${opsPending.count === 1 ? '' : 's'} pending today`, count: opsPending.count ?? 0 }
    else s.operations = { level: 'ok', message: 'Nothing pending today' }

    // Personal Assistant
    if (failed(tasksDue) || failed(unread)) s.assistant = unknown
    else {
      const n = (tasksDue.count ?? 0) + (unread.count ?? 0)
      s.assistant = n > 0
        ? { level: 'warning', message: `${tasksDue.count ?? 0} task${tasksDue.count === 1 ? '' : 's'} due · ${unread.count ?? 0} unread`, count: n }
        : { level: 'ok', message: 'Nothing due right now' }
    }

    for (const k of ALL_KEYS) if (!s[k]) s[k] = unknown
    setStatus(s)
    setLoaded(true)
  }, [business.id])

  useDataChanged(load)

  useEffect(() => {
    load()
    const t = setInterval(load, 120_000)
    return () => clearInterval(t)
  }, [load])

  return { status, loaded, reload: load }
}
