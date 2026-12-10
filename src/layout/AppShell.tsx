import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  BarChart3, Briefcase, Calculator, ClipboardList, Coffee, FileText, LogOut, Menu, Package, Settings, Sparkles, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { formatManilaDateTime, formatPeso } from '../lib/format'
import { ROUTE_PERM, roleLabel, usePerms } from '../lib/permissions'
import { useTopBarStats } from './useTopBarStats'
import NotificationCenter from './NotificationCenter'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Virtual Café', icon: Coffee },
  { to: '/overview', label: 'Business Overview', icon: Briefcase },
  { to: '/sales', label: 'Sales', icon: BarChart3 },
  { to: '/expenses', label: 'Expenses', icon: Calculator },
  { to: '/inventory', label: 'Inventory', icon: Package },
  { to: '/operations', label: 'Operations', icon: ClipboardList },
  { to: '/personal', label: 'Personal Assistant', icon: Sparkles },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
]

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])
  const { date, time } = formatManilaDateTime(now)
  return (
    <div className="leading-tight">
      <div className="text-sm font-extrabold text-cream">{time}</div>
      <div className="text-[11px] text-latte/80">{date}</div>
    </div>
  )
}

function Stat({ label, value, hint, tone = 'default', compact = false }: { label: string; value: string; hint?: string; tone?: 'default' | 'muted' | 'good' | 'bad'; compact?: boolean }) {
  const color = { default: 'text-cream', muted: 'text-latte/70', good: 'text-[#b9cf8f]', bad: 'text-[#f0a48f]' }[tone]
  if (compact) {
    // Phones: three equal boxes that always fit; labels wrap, big amounts drop the centavos
    const v = value.length > 10 ? value.replace(/\.\d{2}$/, '') : value
    return (
      <div className="min-w-0 rounded-xl bg-white/5 px-2 py-1.5" title={hint ?? `${label}: ${value}`}>
        <div className="text-[9.5px] font-bold uppercase leading-tight tracking-wide text-latte/60">{label}</div>
        <div className={`text-[13px] font-extrabold leading-tight [overflow-wrap:anywhere] ${color}`}>{v}</div>
      </div>
    )
  }
  return (
    <div className="min-w-0 shrink-0 rounded-xl bg-white/5 px-3 py-1.5" title={hint}>
      <div className="whitespace-nowrap text-[10px] font-bold uppercase tracking-wider text-latte/60">{label}</div>
      <div className={`whitespace-nowrap text-sm font-extrabold ${color}`}>{value}</div>
    </div>
  )
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { can: allowed } = usePerms()
  const showMoney = allowed('sales.view')
  const { business } = useBusiness()
  const stats = useTopBarStats()
  const pm = stats.profitMonth
  const profitValue = pm && pm.value !== null ? formatPeso(pm.value) : 'Not enough data'
  const profitTone = !pm || pm.value === null ? 'muted' : pm.value >= 0 ? 'good' : 'bad'

  const salesValue =
    stats.loading ? '…'
    : stats.sales?.kind === 'value' ? formatPeso(stats.sales.netSales)
    : 'Not connected'
  const expensesValue =
    stats.loading ? '…'
    : stats.expensesToday && stats.expensesToday.count > 0 ? formatPeso(stats.expensesToday.total)
    : 'None recorded'

  return (
    <header className="sticky top-0 z-30 border-b print:hidden border-black/20 bg-roast/95 backdrop-blur">
      <div className="flex items-center gap-3 px-3 py-2 md:px-5">
        <button className="rounded-lg p-2 text-cream hover:bg-white/10 lg:hidden" onClick={onMenu} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-maroon">
            {business.logo_url
              ? <img src={business.logo_url} alt="" className="h-full w-full bg-cream object-contain" />
              : <Coffee className="h-5 w-5 text-cream" />}
          </div>
          <div className="hidden leading-tight sm:block">
            <div className="font-display text-sm text-cream">{business.name}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-latte/80">
              <span className={`h-2 w-2 rounded-full ${stats.businessStatus.open ? 'bg-[#9fd36b]' : 'bg-latte/40'}`} />
              {stats.businessStatus.label}
            </div>
          </div>
        </div>

        <div className="ml-auto hidden items-center gap-2 md:flex">
          {showMoney && <><Stat label="Today's sales" value={salesValue} tone={stats.sales?.kind === 'value' ? 'default' : 'muted'}
            hint={stats.sales?.kind === 'value' ? `Net sales, ${stats.sales.transactions} transactions` : 'Connect Loyverse in Settings to see real sales'} />
          <Stat label="Today's expenses" value={expensesValue} tone={stats.expensesToday?.count ? 'default' : 'muted'}
            hint="Expenses dated today, from the Accountant's records" />
          <Stat label={`Profit this month${pm?.value !== null && pm?.estimated ? ' (est.)' : ''}`} value={profitValue} tone={profitTone}
            hint={pm?.reason ?? 'Profit needs synced sales plus recorded costs.'} /></>}
        </div>

        <div className="ml-auto flex items-center gap-3 md:ml-2">
          <div className="hidden sm:block"><Clock /></div>
          <NotificationCenter />
        </div>
      </div>
      {/* Mobile: the same figures in a compact strip */}
      {showMoney && <div className="grid grid-cols-3 gap-1.5 px-3 pb-2 md:hidden">
        <Stat compact label="Sales today" value={salesValue} tone={stats.sales?.kind === 'value' ? 'default' : 'muted'} />
        <Stat compact label="Expenses today" value={expensesValue} tone={stats.expensesToday?.count ? 'default' : 'muted'} />
        <Stat compact label="Profit (month)" value={profitValue} tone={profitTone} hint={pm?.reason} />
      </div>}
      {stats.error && <div className="bg-alert/80 px-4 py-1 text-xs text-white">Couldn't refresh the top bar: {stats.error}</div>}
    </header>
  )
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { signOut, user } = useAuth()
  const { can, role } = usePerms()
  return (
    <nav className="flex h-full flex-col gap-1 p-3">
      {NAV_ITEMS.filter(({ to }) => can(ROUTE_PERM[to])).map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold transition ${
              isActive ? 'bg-maroon text-cream shadow-[var(--shadow-card)]' : 'text-roast hover:bg-latte/60'
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" />
          {label}
        </NavLink>
      ))}
      <div className="mt-auto border-t border-latte pt-3">
        <div className="truncate px-3 text-xs text-sepia" title={user?.email ?? ''}>{user?.email}</div>
        <div className="px-3 pb-2 text-[11px] font-bold uppercase tracking-wide text-caramel">{roleLabel(role)}</div>
        <button className="btn-ghost w-full !justify-start" onClick={signOut}>
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </nav>
  )
}

export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setMenuOpen(false), [location.pathname])

  return (
    <div className="flex h-full flex-col print:block print:h-auto">
      <TopBar onMenu={() => setMenuOpen(true)} />
      <div className="flex min-h-0 flex-1 print:block">
        <aside className="hidden w-60 shrink-0 border-r border-latte bg-cream/70 lg:block print:!hidden">
          <NavList />
        </aside>

        {/* Mobile menu */}
        <AnimatePresence>
          {menuOpen && (
            <>
              <motion.div className="fixed inset-0 z-40 bg-espresso/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                onClick={() => setMenuOpen(false)} />
              <motion.aside className="fixed inset-y-0 left-0 z-50 w-72 bg-cream shadow-[var(--shadow-pop)] lg:hidden"
                initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', damping: 26, stiffness: 260 }}>
                <div className="flex items-center justify-between border-b border-latte p-3">
                  <span className="font-display text-lg text-maroon">Menu</span>
                  <button className="rounded-lg p-2 hover:bg-latte/60" onClick={() => setMenuOpen(false)} aria-label="Close menu">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <NavList onNavigate={() => setMenuOpen(false)} />
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        <main className="min-w-0 flex-1 overflow-y-auto print:overflow-visible">
          <AnimatePresence mode="wait">
            <motion.div key={location.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}
