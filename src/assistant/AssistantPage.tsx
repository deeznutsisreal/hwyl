import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { useAuth } from '../auth/AuthProvider'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'
import { ErrorState } from '../components/States'
import { friendly, runMyRollover } from './data'
import TodayTab from './TodayTab'
import { ArchiveTab, OverdueTab, TasksTab } from './TaskTabs'
import GoalsTab from './GoalsTab'
import HabitsTab from './HabitsTab'
import RemindersTab from './RemindersTab'

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'tasks', label: 'All tasks' },
  { id: 'overdue', label: 'Overdue & carried' },
  { id: 'archive', label: 'Completed' },
  { id: 'goals', label: 'Life goals' },
  { id: 'habits', label: 'Habits' },
  { id: 'reminders', label: 'Reminders' },
] as const
type TabId = (typeof TABS)[number]['id']

export default function AssistantPage() {
  const { settings } = useBusiness()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'today') as TabId
  const setTab = (t: TabId) => setParams(t === 'today' ? {} : { tab: t }, { replace: true })
  const [setupError, setSetupError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  // Make sure today's list is up to date (safe to run any number of times),
  // in case the midnight job hasn't run yet or isn't switched on.
  useEffect(() => {
    runMyRollover().catch((err) => setSetupError(friendly(err))).finally(() => setReady(true))
  }, [])

  const saved = settings.characters?.assistant as (Partial<Appearance> & { name?: string }) | undefined
  const name = saved?.name?.trim() || 'Mika'
  const firstName = (user?.user_metadata?.full_name as string | undefined)?.split(' ')[0] || 'there'

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>
      <header className="flex items-center gap-4">
        <div className="flex h-20 w-16 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-cream to-latte shadow-[var(--shadow-card)]">
          <AvatarBadge look={resolveAppearance('assistant', saved)} accessory={ROLE_ACCESSORY.assistant} size={50} animated />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-sepia">{name} · Personal Assistant</p>
          <h1 className="font-display text-3xl text-espresso">Your day & your life goals</h1>
          <p className="text-sm text-sepia">Tasks, habits, reminders and the big things you’re working toward.</p>
        </div>
      </header>

      <nav className="-mx-4 flex gap-1 overflow-x-auto border-b border-latte px-4 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,#000_85%,transparent)] sm:mx-0 sm:px-0" role="tablist" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`shrink-0 border-b-2 px-4 py-2 text-sm font-bold transition ${tab === t.id ? 'border-maroon text-maroon' : 'border-transparent text-sepia hover:text-roast'}`}>
            {t.label}
          </button>
        ))}
      </nav>

      {setupError && <ErrorState message={setupError} />}
      {ready && (
        <>
          {tab === 'today' && <TodayTab name={firstName} />}
          {tab === 'tasks' && <TasksTab />}
          {tab === 'overdue' && <OverdueTab />}
          {tab === 'archive' && <ArchiveTab />}
          {tab === 'goals' && <GoalsTab />}
          {tab === 'habits' && <HabitsTab />}
          {tab === 'reminders' && <RemindersTab />}
        </>
      )}
    </div>
  )
}
