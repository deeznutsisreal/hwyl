import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { BusinessProvider } from './business/BusinessProvider'
import { FullScreenError, FullScreenLoading } from './components/States'
import { isSupabaseConfigured } from './lib/supabase'
import AppShell from './layout/AppShell'
import CafePage from './pages/CafePage'
import LoginPage from './pages/LoginPage'
import SettingsPage from './pages/SettingsPage'
import { LoadingState } from './components/States'

// Loaded only when opened, so the café itself loads fast
const AccountantPage = lazy(() => import('./accountant/AccountantPage'))
const AssistantPage = lazy(() => import('./assistant/AssistantPage'))
const SalesPage = lazy(() => import('./sales/SalesPage'))
const GMPage = lazy(() => import('./finance/GMPage'))
const InventoryPage = lazy(() => import('./inventory/InventoryPage'))
const OperationsPage = lazy(() => import('./operations/OperationsPage'))
const ReportsPage = lazy(() => import('./reports/ReportsPage'))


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
        <Route path="overview" element={<Suspense fallback={<LoadingState label="Finding Ramon…" />}><GMPage /></Suspense>} />
        <Route path="sales" element={<Suspense fallback={<LoadingState label="Opening the till…" />}><SalesPage /></Suspense>} />
        <Route path="expenses" element={<Suspense fallback={<LoadingState label="Opening Lito’s office…" />}><AccountantPage /></Suspense>} />
        <Route path="inventory" element={<Suspense fallback={<LoadingState label="Checking the shelves…" />}><InventoryPage /></Suspense>} />
        <Route path="operations" element={<Suspense fallback={<LoadingState label="Finding Jun…" />}><OperationsPage /></Suspense>} />
        <Route path="personal" element={<Suspense fallback={<LoadingState label="Finding Mika…" />}><AssistantPage /></Suspense>} />
        <Route path="reports" element={<Suspense fallback={<LoadingState label="Opening the filing cabinet…" />}><ReportsPage /></Suspense>} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
