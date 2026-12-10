import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage, manilaToday } from '../lib/format'
import { useBusiness } from '../business/BusinessProvider'

export type PlClass = 'operating' | 'cogs_purchase' | 'capital'
export type PaymentStatus = 'paid' | 'unpaid'
export type Frequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly'

export interface Category {
  id: string
  name: string
  pl_class: PlClass
  is_system: boolean
  is_active: boolean
  sort_order: number
}

export interface Supplier {
  id: string
  name: string
  contact_person: string | null
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  is_active: boolean
}

export interface Expense {
  id: string
  business_id: string
  name: string
  category_id: string
  amount: number
  transaction_date: string
  payment_method: string
  supplier_id: string | null
  vendor_name: string | null
  description: string | null
  receipt_path: string | null
  is_recurring: boolean
  recurrence_frequency: Frequency | null
  recurring_parent_id: string | null
  payment_status: PaymentStatus
  payment_date: string | null
  import_batch_id: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
  expense_categories?: { name: string; pl_class: PlClass } | null
  suppliers?: { name: string } | null
}

export const PAYMENT_METHODS: { value: string; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'gcash', label: 'GCash' },
  { value: 'maya', label: 'Maya' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'credit_card', label: 'Credit card' },
  { value: 'debit_card', label: 'Debit card' },
  { value: 'check', label: 'Check' },
  { value: 'other', label: 'Other' },
]
export const paymentMethodLabel = (v: string) => PAYMENT_METHODS.find((p) => p.value === v)?.label ?? v

export const PL_CLASS: Record<PlClass, { label: string; short: string; color: string; help: string }> = {
  operating: { label: 'Operating expense', short: 'Operating', color: '#a8414a', help: 'Day-to-day running costs: rent, salaries, utilities, marketing…' },
  cogs_purchase: { label: 'Stock purchase', short: 'Stock', color: '#c28a2e', help: 'Ingredients & packaging. Counted as cost of goods when items sell, not again as an expense.' },
  capital: { label: 'Equipment / asset', short: 'Equipment', color: '#3a72b5', help: 'Long-lasting purchases like machines or furniture. Money out, but not a monthly expense.' },
}

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Yearly' },
]

export const EXPENSE_SELECT = '*, expense_categories(name, pl_class), suppliers(name)'

// ---------------------------------------------------------------- dates

export function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` }
}

export function currentMonth(): string {
  return manilaToday().slice(0, 7)
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(ym: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-PH', { month: style, year: 'numeric', timeZone: 'UTC' })
}

export function formatDate(d: string | null | undefined): string {
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

/** Next due date for a recurring bill; month-end days are clamped (Jan 31 -> Feb 28). */
export function nextDueDate(from: string, freq: Frequency): string {
  const [y, m, d] = from.split('-').map(Number)
  if (freq === 'weekly') {
    const dt = new Date(Date.UTC(y, m - 1, d + 7))
    return dt.toISOString().slice(0, 10)
  }
  const add = freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : 12
  const target = new Date(Date.UTC(y, m - 1 + add, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, lastDay))
  return target.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------- hooks

export function useCategories() {
  const { business } = useBusiness()
  const [categories, setCategories] = useState<Category[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('expense_categories').select('id, name, pl_class, is_system, is_active, sort_order')
      .eq('business_id', business.id).order('sort_order').order('name')
    if (error) setError(errorMessage(error))
    else { setCategories(data as Category[]); setError(null) }
    setLoading(false)
  }, [business.id])
  useEffect(() => { load() }, [load])
  return { categories, error, loading, reload: load }
}

export function useSuppliers() {
  const { business } = useBusiness()
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.from('suppliers').select('id, name, contact_person, phone, email, address, notes, is_active')
      .eq('business_id', business.id).order('name')
    if (error) setError(errorMessage(error))
    else { setSuppliers(data as Supplier[]); setError(null) }
    setLoading(false)
  }, [business.id])
  useEffect(() => { load() }, [load])
  return { suppliers, error, loading, reload: load }
}

/** Fetch every expense in a date range (a café's monthly volume is small, so this stays fast). */
export async function fetchExpenses(businessId: string, from: string, to: string, limit = 5000): Promise<Expense[]> {
  const { data, error } = await supabase.from('expenses').select(EXPENSE_SELECT)
    .eq('business_id', businessId).gte('transaction_date', from).lte('transaction_date', to)
    .order('transaction_date', { ascending: false }).order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []).map((e) => ({ ...e, amount: Number(e.amount) })) as Expense[]
}

// ---------------------------------------------------------------- receipts

export async function uploadReceipt(businessId: string, expenseId: string, file: File): Promise<string> {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-60)
  const path = `${businessId}/${expenseId}/${Date.now()}-${safe}`
  const { error } = await supabase.storage.from('receipts').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return path
}

export async function removeReceipt(path: string | null | undefined) {
  if (!path) return
  await supabase.storage.from('receipts').remove([path]) // best effort; the expense row is what matters
}

export async function openReceipt(path: string) {
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 120)
  if (error) throw error
  window.open(data.signedUrl, '_blank', 'noopener')
}

export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
export const RECEIPT_MAX = 10 * 1024 * 1024

/** Friendlier wording for common database errors. */
export function explainError(err: unknown): string {
  const msg = errorMessage(err)
  if (/violates foreign key constraint/i.test(msg)) return 'This is still used by existing records, so it can’t be deleted. You can deactivate it instead.'
  if (/uq_expense_categories_name|uq_suppliers_name|duplicate key/i.test(msg)) return 'That name already exists.'
  if (/row-level security/i.test(msg)) return 'You don’t have permission to change this.'
  return msg
}
