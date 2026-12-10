import { useSearchParams } from 'react-router-dom'
import { useBusiness } from '../business/BusinessProvider'
import { usePerms } from '../lib/permissions'
import CharacterHeader, { Tabs } from '../components/CharacterHeader'
import { useCategories, useSuppliers } from '../accountant/data'
import { SuppliersTab } from '../accountant/ManageTabs'
import { useItems } from './data'
import StockTab from './StockTab'
import { HistoryTab, InventorySettingsTab, RecipesTab, UsageTab } from './MoreTabs'

const TABS = [
  { id: 'stock', label: 'Stock' },
  { id: 'history', label: 'History' },
  { id: 'usage', label: 'Usage vs recipes' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'settings', label: 'Settings' },
] as const
type TabId = (typeof TABS)[number]['id']

export default function InventoryPage() {
  const { settings } = useBusiness()
  const [params, setParams] = useSearchParams()
  const { can } = usePerms()
  const visible = TABS.filter((t) => t.id === 'stock' || t.id === 'history' || can(t.id === 'settings' ? 'inventory.settings' : 'inventory.recipes'))
  const tab = (visible.find((t) => t.id === params.get('tab'))?.id ?? 'stock') as TabId
  const itemFilter = params.get('item') ?? ''
  const setTab = (t: TabId, extra: Record<string, string> = {}) => setParams(t === 'stock' ? {} : { tab: t, ...extra }, { replace: true })
  const inv = useItems()
  const sups = useSuppliers()
  const cats = useCategories()

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <CharacterHeader role="inventory" fallbackName="Tess" roleTitle="Inventory Manager" title="Inventory"
        subtitle={<>What’s on the shelves, what it’s worth and what needs reordering. {settings.auto_deduct_inventory ? 'Sales deduct stock automatically.' : 'Stock changes only when you record it.'}</>} />
      <Tabs tabs={visible} value={tab} onChange={(t) => setTab(t)} />
      {tab === 'stock' && <StockTab {...inv} suppliers={sups.suppliers} categories={cats.categories} onHistory={(id) => setTab('history', { item: id })} />}
      {tab === 'history' && <HistoryTab items={inv.items} itemId={itemFilter} setItemId={(v) => setTab('history', v ? { item: v } : {})} />}
      {tab === 'usage' && <UsageTab />}
      {tab === 'recipes' && <RecipesTab items={inv.items} />}
      {tab === 'suppliers' && <SuppliersTab suppliers={sups.suppliers} loading={sups.loading} error={sups.error} reload={sups.reload} />}
      {tab === 'settings' && <InventorySettingsTab />}
    </div>
  )
}
