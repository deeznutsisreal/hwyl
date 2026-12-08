import { useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { Coffee, LogIn, UserPlus } from 'lucide-react'
import { anonKeyHint, supabase, supabaseHost, supabaseLooksRight } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { Spinner } from '../components/States'

export default function LoginPage({ staff = false }: { staff?: boolean }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) {
          setInfo('Account created. Check your email and click the confirmation link, then sign in here.')
          setMode('signin')
        }
      }
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg === 'Invalid login credentials' ? 'Wrong email or password.' : msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-roast p-4">
      {/* warm café glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full bg-amber/20 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-40 bg-gradient-to-t from-espresso to-transparent" />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="relative w-full max-w-sm"
      >
        <div className="mb-6 flex flex-col items-center text-center text-cream">
          <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-maroon shadow-[var(--shadow-pop)]">
            <Coffee className="h-8 w-8 text-cream" />
          </div>
          <h1 className="font-display text-3xl">HWYL</h1>
          <p className="text-sm text-latte/80">{staff ? 'Staff attendance' : <>Life &amp; Business Simulator</>}</p>
        </div>

        <form onSubmit={handleSubmit} className="card space-y-4 p-6">
          <h2 className="font-display text-xl text-maroon">{staff ? 'Sign in to clock in or out' : mode === 'signin' ? 'Welcome back' : 'Create your account'}</h2>
          {staff && <p className="text-sm text-sepia">Use the email and password the owner gave you.</p>}

          {mode === 'signup' && (
            <div>
              <label className="label" htmlFor="name">Your name</label>
              <input id="name" className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />
          </div>

          {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert">{error}</p>}
          {info && <p className="rounded-lg bg-sage/15 p-2 text-sm text-leaf">{info}</p>}

          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? <Spinner className="!h-4 !w-4" /> : mode === 'signin' ? <LogIn className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            {mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>

          {!staff && <button
            type="button"
            className="w-full text-center text-xs font-bold text-sepia underline-offset-2 hover:underline"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin')
              setError(null)
            }}
          >
            {mode === 'signin' ? 'First time here? Create the owner account' : 'Already have an account? Sign in'}
          </button>}
        </form>

        {/* Connection details: helps spot a wrong Supabase address. Nothing secret is shown. */}
        <div className={`mt-4 rounded-xl px-3 py-2 text-center text-[11px] ${supabaseLooksRight ? 'text-latte/60' : 'bg-alert/80 text-white'}`}>
          Connecting to: <b>{supabaseHost}</b> · key: {anonKeyHint}
          {!supabaseLooksRight && <div className="mt-1">This should end in “.supabase.co”. Fix VITE_SUPABASE_URL in Vercel, then redeploy.</div>}
        </div>
      </motion.div>
    </div>
  )
}
