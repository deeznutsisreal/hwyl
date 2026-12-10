import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Save } from 'lucide-react'
import { useBusiness, type OperatingDay } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import CharacterEditor from '../settings/CharacterEditor'
import LogoUploader from '../settings/LogoUploader'
import SystemCheck from '../settings/SystemCheck'
import TeamSettings from '../settings/TeamSettings'
import PersonalSettings from '../settings/PersonalSettings'
import LoyverseSettings from '../settings/LoyverseSettings'
import { InventoryUnits, NotificationPreferences, SettingsElsewhere } from '../settings/MoreSettings'
import { Spinner } from '../components/States'

const DAYS: { key: string; label: string }[] = [
  { key: 'mon', label: 'Monday' }, { key: 'tue', label: 'Tuesday' }, { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' }, { key: 'fri', label: 'Friday' }, { key: 'sat', label: 'Saturday' }, { key: 'sun', label: 'Sunday' },
]

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-display text-xl text-maroon">{title}</h2>
      {description && <p className="mt-1 text-sm text-sepia">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function SaveBar({ busy, saved, error }: { busy: boolean; saved: boolean; error: string | null }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="submit" className="btn-primary" disabled={busy}>
        {busy ? <Spinner className="!h-4 !w-4" /> : <Save className="h-4 w-4" />} Save
      </button>
      {saved && <span className="flex items-center gap-1 text-sm font-bold text-leaf"><CheckCircle2 className="h-4 w-4" /> Saved</span>}
      {error && <span className="text-sm text-alert">{error}</span>}
    </div>
  )
}

function useSaver() {
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(fn: () => Promise<void>) {
    setBusy(true); setSaved(false); setError(null)
    try { await fn(); setSaved(true) } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  return { busy, saved, error, run }
}

function BusinessProfile() {
  const { business, role, refresh } = useBusiness()
  const [name, setName] = useState(business.name)
  const [address, setAddress] = useState(business.address ?? '')
  const s = useSaver()
  const canEdit = role !== 'staff'

  function submit(e: FormEvent) {
    e.preventDefault()
    s.run(async () => {
      const { error } = await supabase.from('businesses').update({ name: name.trim(), address: address.trim() || null }).eq('id', business.id)
      if (error) throw error
      await refresh()
    })
  }

  return (
    <Section title="Business profile">
      <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="label" htmlFor="bname">Business name</label>
          <input id="bname" className="input" required value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
        </div>
        <div className="md:col-span-2">
          <label className="label" htmlFor="baddr">Address</label>
          <textarea id="baddr" className="input" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} disabled={!canEdit} />
        </div>
        <div>
          <label className="label">Currency</label>
          <input className="input" value="Philippine Peso (₱ PHP)" disabled />
        </div>
        <div>
          <label className="label">Timezone</label>
          <input className="input" value="Asia/Manila (PHT, UTC+8)" disabled />
        </div>
        <div className="md:col-span-2"><LogoUploader /></div>
        {canEdit && <div className="md:col-span-2"><SaveBar {...s} /></div>}
      </form>
    </Section>
  )
}

function OperatingHours() {
  const { business, settings, refresh } = useBusiness()
  const [hours, setHours] = useState<Record<string, OperatingDay>>(settings.operating_hours)
  const s = useSaver()

  function update(day: string, patch: Partial<OperatingDay>) {
    setHours((h) => ({ ...h, [day]: { ...h[day], ...patch } }))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    s.run(async () => {
      for (const d of DAYS) {
        const h = hours[d.key]
        if (!h.closed && h.close <= h.open) throw new Error(`${d.label}: closing time must be after opening time.`)
      }
      const { error } = await supabase.from('business_settings').update({ operating_hours: hours }).eq('business_id', business.id)
      if (error) throw error
      await refresh()
    })
  }

  return (
    <Section title="Operating hours" description="Used for the Open / Closed indicator in the top bar (Philippine time).">
      <form onSubmit={submit}>
        <div className="divide-y divide-latte">
          {DAYS.map((d) => {
            const h = hours[d.key] ?? { open: '07:00', close: '21:00', closed: false }
            return (
              <div key={d.key} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-28 text-sm font-bold">{d.label}</span>
                <label className="flex items-center gap-2 text-sm text-sepia">
                  <input type="checkbox" checked={h.closed} onChange={(e) => update(d.key, { closed: e.target.checked })} className="accent-maroon" />
                  Closed
                </label>
                {!h.closed && (
                  <div className="flex items-center gap-2">
                    <input type="time" className="input !w-32" value={h.open} onChange={(e) => update(d.key, { open: e.target.value })} aria-label={`${d.label} opening time`} />
                    <span className="text-sepia">to</span>
                    <input type="time" className="input !w-32" value={h.close} onChange={(e) => update(d.key, { close: e.target.value })} aria-label={`${d.label} closing time`} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <SaveBar {...s} />
      </form>
    </Section>
  )
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>
      <h1 className="font-display text-3xl text-espresso">Settings</h1>
      <BusinessProfile />
      <OperatingHours />
      <TeamSettings />
      <CharacterEditor />
      <LoyverseSettings />
      <NotificationPreferences />
      <PersonalSettings />
      <InventoryUnits />
      <SettingsElsewhere />
      <SystemCheck />
    </div>
  )
}
