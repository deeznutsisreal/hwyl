import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'

export type StockStatus = 'out_of_stock' | 'low' | 'overstocked' | 'ok'
export type MovementType = 'opening' | 'purchase' | 'adjustment' | 'count' | 'waste' | 'spoilage' | 'usage' | 'sale_deduction' | 'return_to_supplier'

export interface Item {
  id: string; business_id: string; name: string; category: string; unit: string
  minimum_stock: number; maximum_stock: number | null; purchase_price: number | null
  supplier_id: string | null; expiration_date: string | null; loyverse_variant_id: string | null
  is_active: boolean; notes: string | null
  current_stock: number; movement_count: number | null; last_purchase_date: string | null; last_count_date: string | null
  stock_status: StockStatus; stock_value: number | null; expiring_soon: boolean
}

export interface Movement {
  id: string; item_id: string; movement_type: MovementType; quantity: number; unit_cost: number | null; total_cost: number | null
  counted_quantity: number | null; supplier_id: string | null; expense_id: string | null; source_receipt_id: string | null
  movement_date: string; reference: string | null; notes: string | null
  inventory_items?: { name: string; unit: string } | null; suppliers?: { name: string } | null
}

export const ITEM_CATEGORIES: { value: string; label: string }[] = [
  { value: 'coffee_beans', label: 'Coffee beans' }, { value: 'milk', label: 'Milk & dairy' }, { value: 'syrups', label: 'Syrups & sauces' },
  { value: 'chocolate', label: 'Chocolate' }, { value: 'matcha', label: 'Matcha' }, { value: 'tea', label: 'Tea' }, { value: 'fruits', label: 'Fruits' },
  { value: 'sugar', label: 'Sugar & sweeteners' }, { value: 'ice', label: 'Ice' }, { value: 'cups', label: 'Cups' }, { value: 'lids', label: 'Lids' },
  { value: 'straws', label: 'Straws' }, { value: 'packaging', label: 'Packaging' }, { value: 'other', label: 'Other' },
]
export const categoryLabel = (v: string) => ITEM_CATEGORIES.find((c) => c.value === v)?.label ?? v

export const STATUS: Record<StockStatus, { label: string; cls: string }> = {
  out_of_stock: { label: 'Out of stock', cls: 'bg-alert/15 text-alert' },
  low: { label: 'Low', cls: 'bg-amber/25 text-roast' },
  overstocked: { label: 'Overstocked', cls: 'bg-sage/25 text-leaf' },
  ok: { label: 'OK', cls: 'bg-leaf/10 text-leaf' },
}

export const MOVEMENT: Record<MovementType, { label: string; sign: 1 | -1 | 0 }> = {
  opening: { label: 'Opening stock', sign: 1 }, purchase: { label: 'Purchase', sign: 1 }, adjustment: { label: 'Adjustment', sign: 0 },
  count: { label: 'Physical count', sign: 0 }, waste: { label: 'Waste', sign: -1 }, spoilage: { label: 'Spoilage', sign: -1 },
  usage: { label: 'Used (recorded)', sign: -1 }, sale_deduction: { label: 'Sold (auto-deducted)', sign: -1 }, return_to_supplier: { label: 'Returned to supplier', sign: -1 },
}

export const qty = (v: number | null | undefined, unit = '') =>
  v === null || v === undefined ? '–' : `${Number(v).toLocaleString('en-PH', { maximumFractionDigits: 3 })}${unit ? ' ' + unit : ''}`

export const toNum = <T,>(r: Record<string, unknown>, keys: string[]) => {
  const o = { ...r }
  for (const k of keys) if (o[k] !== null && o[k] !== undefined) o[k] = Number(o[k])
  return o as T
}

export function useItems() {
  const { business } = useBusiness()
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    const { data, error } = await supabase.from('inventory_item_status').select('*').eq('business_id', business.id).order('name')
    setLoading(false)
    if (error) { setError(errorMessage(error)); return }
    setError(null)
    setItems((data ?? []).map((r) => toNum<Item>(r, ['minimum_stock', 'maximum_stock', 'purchase_price', 'current_stock', 'stock_value', 'movement_count'])))
  }, [business.id])
  useEffect(() => { reload() }, [reload])
  useDataChanged(reload)
  return { items, loading, error, reload }
}
