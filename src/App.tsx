import { Suspense, lazy } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { BusinessProvider } from './business/BusinessProvider'
import { FullScreenError, FullScreenLoading } from './components/States'
import { isSupabaseConfigured } from './lib/supabase'
import AppShell from './layout/AppShell'
import CafePage from './pages/CafePage'
import LoginPage from './pages/LoginPage'
import SettingsPage from './pages/SettingsPage'
import { LoadingState } from './components/States'
import { useAppRole } from './staff/useAppRole'

// Loaded only when opened, so the café itself loads fast
const AccountantPage = lazy(() => import('./accountant/AccountantPage'))
const AssistantPage = lazy(() => import('./assistant/AssistantPage'))
const SalesPage = lazy(() => import('./sales/SalesPage'))
const GMPage = lazy(() => import('./finance/GMPage'))
const InventoryPage = lazy(() => import('./inventory/InventoryPage'))
const OperationsPage = lazy(() => import('./operations/OperationsPage'))
const ReportsPage = lazy(() => import('./reports/ReportsPage'))
const StaffAttendancePage = lazy(() => import('./staff/StaffAttendancePage'))


function Protected() {
  const { session, loading } = useAuth()
  const role = useAppRole(session?.user.id)
  if (loading) return <FullScreenLoading label="Brewing…" />
  if (!session) return <LoginPage />
  if (!role) return <FullScreenLoading label="Brewing…" />
  if (role === 'staff') return <Navigate to="/staff" replace />   // staff never see the owner app
  return (
    <BusinessProvider>
      <AppShell />
    </BusinessProvider>
  )
}

/** Staff attendance: its own page, outside the owner/manager app. */
function StaffGate() {
  const { session, loading, signOut } = useAuth()
  const role = useAppRole(session?.user.id)
  if (loading) return <FullScreenLoading label="Opening your time card…" />
  if (!session) return <LoginPage staff />
  if (!role) return <FullScreenLoading label="Opening your time card…" />
  if (role !== 'staff') {
    return (
      <div className="flex min-h-full items-center justify-center bg-cream p-4">
        <div className="card max-w-md space-y-3 p-6">
          <h1 className="font-display text-xl text-maroon">This page is for staff</h1>
          <p className="text-sm text-roast">You’re signed in as {session.user.email}, an owner/manager account. Staff use this page on their phones to clock in and out. You can see and correct everyone’s attendance in <b>Jun → Attendance</b>.</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/operations?tab=attendance" className="btn-primary">Open attendance</Link>
            <button className="btn-ghost border border-latte" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </div>
    )
  }
  return <Suspense fallback={<FullScreenLoading label="Opening your time card…" />}><StaffAttendancePage /></Suspense>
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
      <Route path="staff" element={<StaffGate />} />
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
