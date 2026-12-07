import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CheckCircle2, CircleDashed, XCircle } from 'lucide-react'
import { CHARACTERS } from '../lib/characters'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'

interface Check {
  label: string
  state: 'ok' | 'pending' | 'fail'
  detail: string
}

/** Live checks that prove the website is talking to your Supabase database. */
function useFoundationChecks() {
  const { business } = useBusiness()
  const [checks, setChecks] = useState<Check[] | null>(null)

  const run = useCallback(async () => {
    const out: Check[] = [{ label: 'Signed in and business loaded', state: 'ok', detail: business.name }]
    try {
      const [cats, tpls, conn] = await Promise.all([
        supabase.from('expense_categories').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
        supabase.from('checklist_templates').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
        supabase.from('loyverse_connections').select('status').eq('business_id', business.id).maybeSingle(),
      ])
      if (cats.error) throw cats.error
      if (tpls.error) throw tpls.error
      if (conn.error) throw conn.error
      out.push({ label: 'Expense categories', state: (cats.count ?? 0) > 0 ? 'ok' : 'fail', detail: `${cats.count ?? 0} found` })
      out.push({ label: 'Operations checklists', state: (tpls.count ?? 0) > 0 ? 'ok' : 'fail', detail: `${tpls.count ?? 0} found` })
      out.push({
        label: 'Loyverse',
        state: conn.data?.status === 'connected' ? 'ok' : 'pending',
        detail: conn.data?.status === 'connected' ? 'Connected' : 'Not connected yet (Phase 5)',
      })
    } catch (err) {
      out.push({ label: 'Database queries', state: 'fail', detail: errorMessage(err) })
    }
    setChecks(out)
  }, [business.id, business.name])

  useEffect(() => {
    run()
  }, [run])
  return checks
}

export default function CafePage() {
  const { business, settings } = useBusiness()
  const checks = useFoundationChecks()

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      {/* Welcome banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-maroon via-roast to-espresso p-6 text-cream shadow-[var(--shadow-pop)] md:p-10">
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-amber/25 blur-3xl" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber">Virtual Café</p>
        <h1 className="mt-2 font-display text-3xl md:text-4xl">Welcome to {business.name}</h1>
        <p className="mt-3 max-w-2xl text-sm text-latte/90 md:text-base">
          The foundations are in. Next phase, this space becomes a playable 2.5D café — kitchen, coffee bar, counter,
          dining areas, office and your personal corner — with your team walking around in it. For now, meet the staff.
        </p>
      </section>

      {/* The six characters */}
      <section>
        <h2 className="mb-3 font-display text-xl text-maroon">Your team</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CHARACTERS.map((c, i) => {
            const name = settings.characters?.[c.key]?.name?.trim() || c.defaultName
            const Icon = c.icon
            return (
              <motion.div key={c.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                <Link
                  to={c.route}
                  className="card group flex h-full gap-4 p-4 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-pop)] focus-visible:outline-2 focus-visible:outline-amber"
                >
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-latte text-maroon transition group-hover:bg-maroon group-hover:text-cream">
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-lg leading-tight text-espresso">{name}</div>
                    <div className="text-xs font-bold uppercase tracking-wide text-sepia">{c.title} · {c.station}</div>
                    <p className="mt-1 text-sm text-espresso/75">{c.blurb}</p>
                  </div>
                </Link>
              </motion.div>
            )
          })}
        </div>
      </section>

      {/* Phase 1 verification */}
      <section className="card p-5">
        <h2 className="font-display text-lg text-maroon">Foundation check</h2>
        <p className="text-sm text-sepia">Live results from your Supabase database.</p>
        <ul className="mt-3 divide-y divide-latte">
          {(checks ?? []).map((c) => (
            <li key={c.label} className="flex items-center gap-3 py-2 text-sm">
              {c.state === 'ok' && <CheckCircle2 className="h-4 w-4 text-leaf" />}
              {c.state === 'pending' && <CircleDashed className="h-4 w-4 text-caramel" />}
              {c.state === 'fail' && <XCircle className="h-4 w-4 text-alert" />}
              <span className="font-bold">{c.label}</span>
              <span className="ml-auto text-right text-sepia">{c.detail}</span>
            </li>
          ))}
          {!checks && <li className="py-2 text-sm text-sepia">Checking…</li>}
        </ul>
      </section>
    </div>
  )
}
