import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { BusinessProvider } from './business/BusinessProvider'
import { FullScreenError, FullScreenLoading } from './components/States'
import { isSupabaseConfigured } from './lib/supabase'
import AppShell from './layout/AppShell'
import CafePage from './pages/CafePage'
import LoginPage from './pages/LoginPage'
import ModulePage from './pages/ModulePage'
import SettingsPage from './pages/SettingsPage'
import { LoadingState } from './components/States'

// Loaded only when opened, so the café itself loads fast
const AccountantPage = lazy(() => import('./accountant/AccountantPage'))

// What each module will contain. These pages show NO figures until built.
const PLANS = {
  overview: { phase: 6, plan: ['Net sales, COGS, gross and operating profit', 'Accrual view vs cash-flow view, clearly separated', 'Daily / weekly / monthly / annual summaries and trends', '"Not enough data" wherever a figure can\'t be calculated'] },
  sales: { phase: 5, plan: ['Secure Loyverse connection and sync (no fabricated data)', 'Gross / net sales, discounts, refunds, transactions', 'Best and least sellers, categories, payment methods', 'Compare any two periods, export to CSV'] },
  inventory: { phase: 6, plan: ['Stock items, purchases, adjustments, waste and spoilage', 'Low-stock alerts and inventory value', 'Recipe mapping and theoretical consumption (never auto-deducted unless you switch it on)', 'CSV import and export'] },
  operations: { phase: 6, plan: ['Employee directory, schedules and attendance', 'Opening, closing and cleaning checklists you can edit', 'Incidents, maintenance and daily manager notes'] },
  personal: { phase: 4, plan: ['Daily tasks with automatic midnight carryover (Manila time) and no duplicates', 'Completed-task archive and overdue view', 'Life goals with milestones and progress', 'Reminders, habits and an in-app notification center'] },
  reports: { phase: 7, plan: ['Sales, expense, profit & loss, cash flow, inventory reports', 'Task completion and goal progress reports', 'Custom date ranges and CSV downloads'] },
}

function Protected() {
  const { session, loading } = useAuth()
  if (loading) return <FullScreenLoading label="Brewing…" />
  if (!session) return <LoginPage />
  return (
    <BusinessProvider>
      <AppShell />
    </BusinessProvider>
  )
}

export default function App() {
  if (!isSupabaseConfigured) {
    return (
      <FullScreenError
        title="Almost there: connect Supabase"
        message="The website can't find your Supabase settings. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY as environment variables (in Vercel: Project → Settings → Environment Variables), then redeploy."
      />
    )
  }

  return (
    <Routes>
      <Route element={<Protected />}>
        <Route index element={<CafePage />} />
        <Route path="overview" element={<ModulePage route="/overview" {...PLANS.overview} />} />
        <Route path="sales" element={<ModulePage route="/sales" {...PLANS.sales} />} />
        <Route path="expenses" element={<Suspense fallback={<LoadingState label="Opening Lito’s office…" />}><AccountantPage /></Suspense>} />
        <Route path="inventory" element={<ModulePage route="/inventory" {...PLANS.inventory} />} />
        <Route path="operations" element={<ModulePage route="/operations" {...PLANS.operations} />} />
        <Route path="personal" element={<ModulePage route="/personal" {...PLANS.personal} />} />
        <Route path="reports" element={<ModulePage route="/reports" title="Reports" {...PLANS.reports} />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
