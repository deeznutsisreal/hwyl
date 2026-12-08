import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Bell, ChevronRight, Plus, X } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'

function Card({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-display text-xl text-maroon">{title}</h2>
      {description && <p className="mt-1 text-sm text-sepia">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

async function saveSettings(businessId: string, patch: Record<string, unknown>) {
  const { error } = await supabase.from('business_settings').update(patch).eq('business_id', businessId)
  if (error) throw error
}

const PREFS: { key: string; label: string; help: string }[] = [
  { key: 'low_stock', label: 'Low stock', help: 'When Tess’s recorded stock drops to an item’s alert level (once a day per item).' },
  { key: 'unpaid_expenses', label: 'Unpaid bills', help: 'Every Monday morning, if some bills have been unpaid for more than a week.' },
  { key: 'sync_errors', label: 'Loyverse problems', help: 'If the automatic sales import fails (for example, the token stopped working).' },
  { key: 'reminders', label: 'Personal reminders', help: 'Mika’s reminders and appointments.' },
]

export function NotificationPreferences() {
  const { business, settings, role, refresh } = useBusiness()
  const canEdit = role !== 'staff'
  const [prefs, setPrefs] = useState<Record<string, boolean>>(settings.notification_preferences ?? {})
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => setPrefs(settings.notification_preferences ?? {}), [settings.notification_preferences])

  async function toggle(key: string, on: boolean) {
    const next = { ...prefs, [key]: on }
    setPrefs(next); setMsg(null)
    try { await saveSettings(business.id, { notification_preferences: next }); await refresh(); setMsg('Saved.') }
    catch (e) { setPrefs(prefs); setMsg(errorMessage(e)) }
  }

  return (
    <Card title="Notifications" description={<>Choose which alerts appear in the bell <Bell className="inline h-3.5 w-3.5" /> at the top. Switching one off stops new alerts of that kind; old ones stay until you dismiss them.</>}>
      <ul className="divide-y divide-latte/70">
        {PREFS.map((p) => {
          const on = prefs[p.key] !== false
          return (
            <li key={p.key} className="flex items-center gap-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-bold text-espresso">{p.label}</div>
                <div className="text-sm text-sepia">{p.help}</div>
              </div>
              <button role="switch" aria-checked={on} aria-label={p.label} disabled={!canEdit} onClick={() => toggle(p.key, !on)}
                className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-leaf' : 'bg-latte'} disabled:opacity-50`}>
                <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-6' : 'left-1'}`} />
              </button>
            </li>
          )
        })}
      </ul>
      {msg && <p className="mt-2 text-sm text-sepia" role="status">{msg}</p>}
      <p className="mt-3 rounded-xl bg-cream/70 p-3 text-xs text-roast">
        <b>Pop-ups on this device:</b> open the bell and tick “Browser pop-ups while HWYL is open”. Your browser then shows new alerts while HWYL is open in a tab.
        HWYL doesn’t send phone push notifications when the website is closed: that would need a separate push service.
      </p>
    </Card>
  )
}

export function InventoryUnits() {
  const { business, settings, role, refresh } = useBusiness()
  const canEdit = role !== 'staff'
  const [units, setUnits] = useState<string[]>(settings.inventory_units ?? [])
  const [add, setAdd] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => setUnits(settings.inventory_units ?? []), [settings.inventory_units])

  async function save(next: string[]) {
    setMsg(null)
    try { await saveSettings(business.id, { inventory_units: next }); setUnits(next); await refresh(); setMsg('Saved.') }
    catch (e) { setMsg(errorMessage(e)) }
  }
  async function remove(u: string) {
    const { count, error } = await supabase.from('inventory_items').select('id', { count: 'exact', head: true }).eq('business_id', business.id).eq('unit', u)
    if (error) { setMsg(errorMessage(error)); return }
    if (count) { setMsg(`“${u}” is used by ${count} stock item${count === 1 ? '' : 's'}, so it stays.`); return }
    save(units.filter((x) => x !== u))
  }
  const clean = add.trim()
  return (
    <Card title="Inventory units" description="The units Tess offers when you add a stock item.">
      <div className="flex flex-wrap gap-2">
        {units.map((u) => (
          <span key={u} className="flex items-center gap-1 rounded-full border border-latte bg-white px-3 py-1 text-sm font-bold text-roast">
            {u}
            {canEdit && <button aria-label={`Remove unit ${u}`} className="rounded-full p-0.5 text-sepia hover:text-alert" onClick={() => remove(u)}><X className="h-3.5 w-3.5" /></button>}
          </span>
        ))}
      </div>
      {canEdit && (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (clean && !units.some((u) => u.toLowerCase() === clean.toLowerCase())) { save([...units, clean]); setAdd('') } }}>
          <input className="input max-w-xs" placeholder="e.g. tray, liter, dozen" value={add} maxLength={20} onChange={(e) => setAdd(e.target.value)} aria-label="New unit" />
          <button className="btn-ghost border border-latte" disabled={!clean}><Plus className="h-4 w-4" /> Add unit</button>
        </form>
      )}
      {msg && <p className="mt-2 text-sm text-sepia" role="status">{msg}</p>}
    </Card>
  )
}

const ELSEWHERE: { label: string; who: string; to: string }[] = [
  { label: 'Sales targets', who: 'Bea · Sales', to: '/sales' },
  { label: 'Expense categories', who: 'Lito · Expenses', to: '/expenses?tab=categories' },
  { label: 'Suppliers', who: 'Lito · Expenses', to: '/expenses?tab=suppliers' },
  { label: 'Recurring bills', who: 'Lito · Expenses', to: '/expenses?tab=recurring' },
  { label: 'Automatic stock deduction', who: 'Tess · Inventory', to: '/inventory?tab=settings' },
  { label: 'Daily checklists', who: 'Jun · Operations', to: '/operations?tab=checklists' },
  { label: 'Staff & attendance logins', who: 'Jun · Operations', to: '/operations?tab=staff' },
  { label: 'Attendance, corrections & café network', who: 'Jun · Operations', to: '/operations?tab=attendance' },
]

export function SettingsElsewhere() {
  return (
    <Card title="Set with each character" description="These settings live next to the work they affect.">
      <div className="grid gap-2 sm:grid-cols-2">
        {ELSEWHERE.map((e) => (
          <Link key={e.label} to={e.to} className="flex items-center justify-between rounded-xl border border-latte bg-white px-4 py-3 hover:border-caramel">
            <span><span className="block font-bold text-espresso">{e.label}</span><span className="text-xs text-sepia">{e.who}</span></span>
            <ChevronRight className="h-4 w-4 text-sepia" />
          </Link>
        ))}
      </div>
    </Card>
  )
}
