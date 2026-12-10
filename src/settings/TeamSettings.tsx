import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Trash2, UserPlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { useBusiness } from '../business/BusinessProvider'
import { roleLabel, type Role } from '../lib/permissions'
import { Spinner } from '../components/States'

interface Member { user_id: string; role: Role; email: string | null; created_at: string; is_me: boolean }
interface Result { ok: boolean; message?: string }

/** Calls the server function api/team.ts with the signed-in Admin's session. No secret ever reaches the browser. */
async function callTeam(action: string, payload: Record<string, unknown>): Promise<Result> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, message: 'Please sign in again.' }
  let res: Response
  try {
    res = await fetch('/api/team', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }) })
  } catch { return { ok: false, message: 'Couldn’t reach the server. Check your connection and try again.' } }
  const text = await res.text()
  try { return JSON.parse(text) as Result } catch {
    return { ok: false, message: res.status === 404 ? 'The team server isn’t available here. It runs on the deployed Vercel site (see README).' : `The server didn’t answer properly (${res.status}).` }
  }
}

export default function TeamSettings() {
  const { business } = useBusiness()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetFor, setResetFor] = useState<string | null>(null)
  const [newPw, setNewPw] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('team_members', { p_business: business.id })
    if (error) { setError(/team_members|schema cache/.test(error.message) ? 'Run 0017_cafe_manager_payroll.sql in Supabase to turn on Cafe Manager logins.' : errorMessage(error)); return }
    setError(null); setMembers((data ?? []) as Member[])
  }, [business.id])
  useEffect(() => { load() }, [load])

  async function run(action: string, payload: Record<string, unknown>, after?: () => void) {
    setBusy(true); setMsg(null)
    const r = await callTeam(action, payload)
    setBusy(false)
    setMsg({ ok: r.ok, text: r.message ?? (r.ok ? 'Done.' : 'Something went wrong.') })
    if (r.ok) { after?.(); load() }
  }
  function create(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 8) { setMsg({ ok: false, text: 'The password must be at least 8 characters.' }); return }
    run('create_cafe_manager', { email: email.trim(), password: pw }, () => { setEmail(''); setPw('') })
  }

  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-display text-xl text-maroon">Team logins</h2>
      <p className="mt-1 text-sm text-sepia">
        A <b>Cafe Manager</b> can see stock and add deliveries, add expenses (and fix the amount on their own), and view attendance.
        They can’t see sales, payroll, pay rates or reports, and can’t delete anything. Staff clock-in logins are set up in Jun → Staff.
      </p>
      {error && <p className="mt-3 text-sm text-alert">{error}</p>}
      {!members && !error && <div className="mt-3"><Spinner /></div>}
      {members && (
        <ul className="mt-3 divide-y divide-latte/70 rounded-xl border border-latte">
          {members.map((m) => (
            <li key={m.user_id} className="p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 flex-1 basis-48 break-all font-bold text-espresso">{m.email ?? 'Unknown email'}{m.is_me && <span className="font-normal text-sepia"> (you)</span>}</span>
                <span className="rounded-full bg-cream px-2 py-0.5 text-xs font-bold text-roast">{roleLabel(m.role)}</span>
              </div>
              {m.role === 'cafe_manager' && !m.is_me && (
                resetFor === m.user_id ? (
                  <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run('reset_cafe_manager_password', { user_id: m.user_id, password: newPw }, () => { setResetFor(null); setNewPw('') }) }}>
                    <div className="min-w-0 flex-1 basis-48"><label className="label" htmlFor={`np-${m.user_id}`}>New password (8+ characters)</label><input id={`np-${m.user_id}`} className="input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={newPw} onChange={(e) => setNewPw(e.target.value)} /></div>
                    <button className="btn-primary !py-2 text-sm" disabled={busy || newPw.length < 8}>Set password</button>
                    <button type="button" className="btn-ghost !py-2 text-sm" onClick={() => setResetFor(null)}>Cancel</button>
                  </form>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className="flex items-center gap-1 rounded-lg border border-latte px-3 py-1 text-xs font-bold text-roast" onClick={() => { setResetFor(m.user_id); setNewPw('') }}><KeyRound className="h-3.5 w-3.5" /> New password</button>
                    <button className="flex items-center gap-1 rounded-lg border border-alert/40 px-3 py-1 text-xs font-bold text-alert" disabled={busy}
                      onClick={() => { if (window.confirm(`Remove ${m.email ?? 'this Cafe Manager'}? They won’t be able to sign in. Expenses and stock they recorded stay.`)) run('remove_cafe_manager', { user_id: m.user_id }) }}>
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={create}>
        <div><label className="label" htmlFor="cm-email">Cafe Manager email</label><input id="cm-email" className="input" type="email" autoComplete="off" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label className="label" htmlFor="cm-pw">Starting password (8+ characters)</label><input id="cm-pw" className="input" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        <button className="btn-primary" disabled={busy}><UserPlus className="h-4 w-4" /> Add Cafe Manager</button>
      </form>
      <p className="mt-2 text-xs text-sepia">Give them the email and password in person. They sign in on the normal login page.</p>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-leaf' : 'text-alert'}`} role="status">{msg.text}</p>}
    </section>
  )
}
