import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, BellRing, Check, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { emitDataChanged, useDataChanged } from '../lib/events'

interface Note { id: string; source: string; severity: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null }

const PREF_KEY = 'hwyl.browserAlerts'
const readPref = () => { try { return localStorage.getItem(PREF_KEY) === 'on' } catch { return false } }
const writePref = (on: boolean) => { try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off') } catch { /* storage unavailable */ } }
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' })
}

/**
 * The bell: in-app notifications from the database. Also checks for due
 * reminders every minute while the site is open, and can show browser
 * pop-ups (only while HWYL is open in a tab; this is not phone push).
 */
export default function NotificationCenter() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState<Note[]>([])
  const [alertsOn, setAlertsOn] = useState(readPref)
  const seen = useRef<Set<string> | null>(null)
  const panel = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('notification_logs').select('id, source, severity, title, body, link, created_at, read_at')
      .is('dismissed_at', null).order('created_at', { ascending: false }).limit(30)
    const list = (data as Note[]) ?? []
    // browser pop-up for anything new since the last check
    if (seen.current && readPref() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const n of list) if (!n.read_at && !seen.current.has(n.id)) new Notification(n.title, { body: n.body ?? undefined, tag: n.id })
    }
    seen.current = new Set(list.map((n) => n.id))
    setNotes(list)
  }, [])

  useDataChanged(load)
  useEffect(() => {
    const tick = async () => {
      await supabase.rpc('process_my_reminders') // safe no-op if nothing is due (or before Phase 4 SQL is run)
      await load()
    }
    tick()
    const t = setInterval(tick, 60_000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => { if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [open])

  const unread = notes.filter((n) => !n.read_at).length

  async function markAllRead() {
    const ids = notes.filter((n) => !n.read_at).map((n) => n.id)
    if (!ids.length) return
    await supabase.from('notification_logs').update({ read_at: new Date().toISOString() }).in('id', ids)
    emitDataChanged()
  }
  async function dismiss(id: string) {
    await supabase.from('notification_logs').update({ dismissed_at: new Date().toISOString(), read_at: new Date().toISOString() }).eq('id', id)
    emitDataChanged()
  }
  async function openNote(n: Note) {
    if (!n.read_at) await supabase.from('notification_logs').update({ read_at: new Date().toISOString() }).eq('id', n.id)
    setOpen(false)
    emitDataChanged()
    if (n.link) navigate(n.link)
  }
  async function toggleAlerts() {
    if (alertsOn) { writePref(false); setAlertsOn(false); return }
    if (typeof Notification === 'undefined') return
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    const on = perm === 'granted'
    writePref(on); setAlertsOn(on)
  }

  return (
    <div className="relative" ref={panel}>
      <button className="relative rounded-lg p-2 text-cream hover:bg-white/10" onClick={() => setOpen((o) => !o)} aria-label={`Notifications: ${unread} unread`} aria-expanded={open}>
        {unread ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-alert px-1 text-[10px] font-bold text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.15 }}
            className="absolute right-0 top-11 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-latte bg-foam text-espresso shadow-[var(--shadow-pop)]">
            <div className="flex items-center justify-between border-b border-latte px-4 py-3">
              <span className="font-display text-lg text-maroon">Notifications</span>
              <button className="text-xs font-bold text-sepia hover:text-maroon disabled:opacity-40" onClick={markAllRead} disabled={!unread}><Check className="mr-1 inline h-3.5 w-3.5" />Mark all read</button>
            </div>
            <ul className="max-h-[60vh] divide-y divide-latte overflow-y-auto">
              {notes.length === 0 && <li className="px-4 py-6 text-center text-sm text-sepia">You’re all caught up.</li>}
              {notes.map((n) => (
                <li key={n.id} className={`flex gap-2 px-4 py-3 ${n.read_at ? '' : 'bg-amber/10'}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : n.severity === 'critical' ? 'bg-alert' : n.severity === 'warning' ? 'bg-amber' : 'bg-maroon'}`} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => openNote(n)}>
                    <div className="text-sm font-bold">{n.title}</div>
                    {n.body && <div className="text-xs text-espresso/75">{n.body}</div>}
                    <div className="mt-0.5 text-[11px] text-sepia">{ago(n.created_at)}</div>
                  </button>
                  <button className="self-start rounded p-1 text-sepia hover:bg-latte/60" onClick={() => dismiss(n.id)} aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
            <div className="border-t border-latte px-4 py-2 text-xs text-sepia">
              {typeof Notification === 'undefined' ? 'This browser can’t show pop-up alerts.' : (
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="accent-maroon" checked={alertsOn} onChange={toggleAlerts} />
                  Browser pop-ups while HWYL is open {Notification.permission === 'denied' && '(blocked in browser settings)'}
                </label>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
