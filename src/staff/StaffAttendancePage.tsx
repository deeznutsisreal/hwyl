import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, KeyRound, LogIn, LogOut, ShieldAlert, Wifi, WifiOff } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { AttendanceNetworkError, callAttendance, durationText, manilaDay, manilaTime, type AttendanceResult } from '../lib/attendanceApi'
import { FullScreenLoading } from '../components/States'

interface Profile {
  linked: boolean
  active?: boolean
  employee?: { id: string; full_name: string; nickname: string | null; position: string | null }
  business?: { name: string; logo_url: string | null }
  restricted?: boolean
  today?: string
  open_shift?: { id: string; work_date: string; clock_in: string } | null
  today_shift?: { start_time: string; end_time: string } | null
  recent?: { work_date: string; clock_in: string | null; clock_out: string | null; status: string; corrected: boolean }[]
}

const hhmm = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t) }, [ms])
  return now
}

/** The staff member's own page: clock in / out, recent shifts, password. Nothing else. */
export default function StaffAttendancePage() {
  const { user, signOut } = useAuth()
  const now = useNow()
  const [p, setP] = useState<Profile | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [net, setNet] = useState<AttendanceResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<AttendanceResult | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const pending = useRef<{ action: string; id: string } | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_staff_profile')
    if (error) { setLoadErr(errorMessage(error)); return }
    setLoadErr(null); setP(data as Profile)
  }, [])
  const checkNetwork = useCallback(async () => {
    try { setNet(await callAttendance('network_check')) } catch { setNet(null) }
  }, [])
  useEffect(() => { load(); checkNetwork() }, [load, checkNetwork])
  useEffect(() => { // keep the network status fresh if they switch Wi-Fi
    const onFocus = () => { load(); checkNetwork() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load, checkNetwork])

  async function act(action: 'clock_in' | 'clock_out') {
    if (busy) return
    setBusy(true); setProblem(null)
    // Reuse the same id when retrying the same action, so a retry can never record twice
    if (!pending.current || pending.current.action !== action) pending.current = { action, id: crypto.randomUUID() }
    try {
      const r = await callAttendance(action, { request_id: pending.current.id })
      if (r.ok) {
        pending.current = null
        setDone(r)
      } else {
        // A definite "no" from the server: the next tap is a fresh request
        pending.current = null
        setProblem(r.message ?? 'That didn’t work. Please try again.')
      }
      await load()
      if (r.code?.startsWith('network')) checkNetwork()
    } catch (e) {
      setProblem(e instanceof AttendanceNetworkError ? `${e.message} Tapping again is safe: it won’t be recorded twice.` : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (loadErr) return <Shell onSignOut={signOut}><div className="card p-5 text-sm text-alert" role="alert">{/my_staff_profile|schema cache/.test(loadErr) ? 'Staff attendance isn’t set up yet. Ask the owner to run the 0016 database update.' : loadErr}</div></Shell>
  if (!p) return <FullScreenLoading label="Opening your time card…" />
  if (!p.linked) return <Shell onSignOut={signOut}><Notice title="This login isn’t linked to a staff member">Ask the owner to set up your attendance login in Jun → Staff. You’re signed in as {user?.email}.</Notice></Shell>
  if (!p.active) return <Shell onSignOut={signOut} cafe={p.business?.name}><Notice title="Your staff record isn’t active">Please talk to the owner or manager.</Notice></Shell>

  const name = p.employee?.nickname || p.employee?.full_name || ''
  const open = p.open_shift
  const restrictedBlocked = p.restricted && net && net.ok && !net.allowed

  return (
    <Shell onSignOut={signOut} cafe={p.business?.name} who={p.employee?.full_name}>
      <section className="card p-5 text-center sm:p-6">
        <p className="text-sm text-sepia">{now.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <p className="font-display text-5xl tabular-nums text-espresso sm:text-6xl" aria-label="Current time in Manila">
          {now.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}
        </p>
        <p className="mt-1 text-xs text-sepia">Philippine time</p>

        {done ? (
          <div className="mt-5 rounded-2xl border-2 border-leaf/40 bg-leaf/10 p-5" role="status" aria-live="polite">
            <CheckCircle2 className="mx-auto h-12 w-12 text-leaf" />
            <p className="mt-2 font-display text-2xl text-espresso">{done.action === 'clock_in' ? 'You’re clocked in' : 'You’re clocked out'}</p>
            <p className="mt-1 text-lg font-bold text-roast">at {manilaTime(done.at)}</p>
            {done.action === 'clock_out' && done.clock_in && <p className="text-sm text-sepia">Shift: {manilaTime(done.clock_in)} – {manilaTime(done.at)} ({durationText(done.clock_in, done.at)})</p>}
            {done.action === 'clock_in' && done.status === 'late' && <p className="text-sm text-roast">Recorded as late (after your scheduled start).</p>}
            {done.replayed && <p className="text-xs text-sepia">(This was already recorded: nothing was added twice.)</p>}
            <button className="btn-primary mt-4 w-full justify-center sm:w-auto" onClick={() => setDone(null)}>Done</button>
          </div>
        ) : (
          <>
            <div className="mt-5 rounded-2xl bg-cream/70 p-4">
              {open ? (
                <>
                  <p className="font-bold text-espresso">Clocked in since {manilaTime(open.clock_in)}</p>
                  <p className="text-sm text-sepia">{durationText(open.clock_in)} so far{open.work_date !== p.today ? ` · started ${manilaDay(open.work_date)}` : ''}</p>
                </>
              ) : (
                <p className="font-bold text-espresso">You’re not clocked in</p>
              )}
              {p.today_shift && <p className="mt-1 text-sm text-roast"><Clock className="mr-1 inline h-4 w-4" />Today’s shift: {hhmm(p.today_shift.start_time)} – {hhmm(p.today_shift.end_time)}</p>}
            </div>

            {p.restricted && (
              <p className={`mt-3 flex items-start justify-center gap-1.5 text-left text-sm ${net?.allowed ? 'text-leaf' : 'text-roast'}`}>
                {net?.allowed ? <Wifi className="mt-0.5 h-4 w-4 shrink-0" /> : <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{!net ? 'Checking the café network…' : net.allowed ? 'You’re on the café network.' : net.ok === false ? (net.message ?? 'Couldn’t check the network.') : 'You’re not on the café Wi-Fi. Connect to it to clock in or out.'}</span>
              </p>
            )}

            {problem && <p className="mt-3 rounded-xl bg-alert/10 p-3 text-left text-sm text-alert" role="alert"><ShieldAlert className="mr-1 inline h-4 w-4" />{problem}</p>}

            <button
              className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-4 text-lg font-bold text-cream shadow-[var(--shadow-card)] transition disabled:opacity-60 ${open ? 'bg-roast hover:bg-espresso' : 'bg-maroon hover:bg-espresso'}`}
              onClick={() => act(open ? 'clock_out' : 'clock_in')}
              disabled={busy}
              aria-busy={busy}
            >
              {open ? <LogOut className="h-6 w-6" /> : <LogIn className="h-6 w-6" />}
              {busy ? 'Saving…' : open ? 'Clock out' : 'Clock in'}
            </button>
            {restrictedBlocked && <p className="mt-2 text-xs text-sepia">You can still try: the server makes the final check.</p>}
          </>
        )}
      </section>

      <section className="card p-4 sm:p-5">
        <h2 className="font-display text-lg text-maroon">Your last two weeks</h2>
        {!p.recent?.length ? <p className="mt-1 text-sm text-sepia">No shifts recorded yet.</p> : (
          <ul className="mt-2 divide-y divide-latte/70">
            {p.recent.map((r) => (
              <li key={r.work_date} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="font-bold text-espresso">{manilaDay(r.work_date)}</span>
                <span className="tabular-nums text-roast">
                  {r.clock_in ? `${manilaTime(r.clock_in)} – ${r.clock_out ? manilaTime(r.clock_out) : 'still in'}` : r.status.replace('_', ' ')}
                  {r.clock_in && r.clock_out && <span className="text-sepia"> · {durationText(r.clock_in, r.clock_out)}</span>}
                  {r.corrected && <span className="ml-1.5 rounded bg-amber/25 px-1.5 text-[11px] font-bold text-roast">corrected by manager</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PasswordCard />
      <p className="px-2 text-center text-xs text-sepia">Hi {name}! This page is only for your attendance. Times are shown in Philippine time.</p>
    </Shell>
  )
}

function Shell({ children, onSignOut, cafe, who }: { children: React.ReactNode; onSignOut: () => void; cafe?: string; who?: string }) {
  return (
    <div className="min-h-full bg-gradient-to-b from-cream to-foam">
      <header className="border-b border-latte/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wide text-sepia">Staff attendance</p>
            <p className="break-words font-display text-lg leading-tight text-espresso">{cafe ?? 'HWYL'}</p>
            {who && <p className="break-words text-xs text-roast">{who}</p>}
          </div>
          <button className="btn-ghost shrink-0 border border-latte !py-1.5 text-sm" onClick={onSignOut}>Sign out</button>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 p-4">{children}</main>
    </div>
  )
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="card p-5"><h1 className="font-display text-xl text-maroon">{title}</h1><p className="mt-1 text-sm text-roast">{children}</p></div>
}

function PasswordCard() {
  const [open, setOpen] = useState(false)
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null)
    if (a.length < 8) { setMsg({ ok: false, text: 'Use at least 8 characters.' }); return }
    if (a !== b) { setMsg({ ok: false, text: 'The two passwords don’t match.' }); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: a })
    setBusy(false)
    if (error) setMsg({ ok: false, text: errorMessage(error) })
    else { setMsg({ ok: true, text: 'Password changed.' }); setA(''); setB(''); setOpen(false) }
  }
  return (
    <section className="card p-4 sm:p-5">
      <button className="flex w-full items-center gap-2 text-left font-bold text-roast" onClick={() => setOpen(!open)} aria-expanded={open}>
        <KeyRound className="h-4 w-4" /> Change my password
      </button>
      {open && (
        <form className="mt-3 grid gap-3" onSubmit={save}>
          <div><label className="label" htmlFor="np1">New password</label><input id="np1" className="input" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></div>
          <div><label className="label" htmlFor="np2">Type it again</label><input id="np2" className="input" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></div>
          <button className="btn-primary justify-center" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
        </form>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
    </section>
  )
}
