import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'
import { ErrorState } from '../components/States'
import { useCategories, useSuppliers } from './data'
import ExpenseList from './ExpenseList'
import MonthlyReport from './MonthlyReport'
import RecurringTab from './RecurringTab'
import ImportExpenses from './ImportExpenses'
import { CategoriesTab, SuppliersTab } from './ManageTabs'
import ExpenseHistory from './ExpenseHistory'
import { usePerms } from '../lib/permissions'

const TABS = [
  { id: 'expenses', label: 'Expenses' },
  { id: 'report', label: 'Monthly report' },
  { id: 'recurring', label: 'Recurring bills' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'categories', label: 'Categories' },
  { id: 'history', label: 'Change history' },
] as const
type TabId = (typeof TABS)[number]['id']

export default function AccountantPage() {
  const { settings } = useBusiness()
  const [params, setParams] = useSearchParams()
  const { can } = usePerms()
  const visible = TABS.filter((t) => t.id === 'expenses' || (t.id === 'history' ? can('expenses.history') : can('expenses.manage_lists')))
  const tab = (visible.find((t) => t.id === params.get('tab'))?.id ?? 'expenses') as TabId
  const setTab = (t: TabId) => setParams(t === 'expenses' ? {} : { tab: t }, { replace: true })

  const cats = useCategories()
  const sups = useSuppliers()
  const [refreshKey, setRefreshKey] = useState(0)
  const bump = () => setRefreshKey((k) => k + 1)
  const [importOpen, setImportOpen] = useState(false)

  const saved = settings.characters?.accountant as (Partial<Appearance> & { name?: string }) | undefined
  const name = saved?.name?.trim() || 'Lito'

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>

      <header className="flex items-center gap-4">
        <div className="flex h-20 w-16 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-cream to-latte shadow-[var(--shadow-card)]">
          <AvatarBadge look={resolveAppearance('accountant', saved)} accessory={ROLE_ACCESSORY.accountant} size={50} animated />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-sepia">{name} · Accountant</p>
          <h1 className="font-display text-3xl text-espresso">Expenses</h1>
          <p className="text-sm text-sepia">Every peso the café spends: bills, suppliers and receipts.</p>
        </div>
      </header>

      <nav className="-mx-4 flex gap-1 overflow-x-auto border-b border-latte px-4 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,#000_85%,transparent)] sm:mx-0 sm:px-0" role="tablist" aria-label="Sections">
        {visible.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`shrink-0 border-b-2 px-4 py-2 text-sm font-bold transition ${tab === t.id ? 'border-maroon text-maroon' : 'border-transparent text-sepia hover:text-roast'}`}>
            {t.label}
          </button>
        ))}
      </nav>

      {cats.error && <ErrorState message={cats.error} onRetry={cats.reload} />}

      {tab === 'expenses' && (
        <ExpenseList categories={cats.categories} suppliers={sups.suppliers} reloadSuppliers={sups.reload} onImport={() => setImportOpen(true)} refreshKey={refreshKey} />
      )}
      {tab === 'report' && <MonthlyReport refreshKey={refreshKey} />}
      {tab === 'recurring' && <RecurringTab categories={cats.categories} suppliers={sups.suppliers} reloadSuppliers={sups.reload} onChanged={bump} refreshKey={refreshKey} />}
      {tab === 'suppliers' && <SuppliersTab suppliers={sups.suppliers} loading={sups.loading} error={sups.error} reload={sups.reload} />}
      {tab === 'history' && <ExpenseHistory />}
      {tab === 'categories' && <CategoriesTab categories={cats.categories} loading={cats.loading} error={cats.error} reload={cats.reload} />}

      <ImportExpenses open={importOpen} onClose={() => setImportOpen(false)} categories={cats.categories} suppliers={sups.suppliers} onImported={bump} />
    </div>
  )
}
