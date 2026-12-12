import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CircleDashed, RefreshCw, XCircle } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'

interface Check { label: string; state: 'ok' | 'pending' | 'fail'; detail: string }

/** Live checks that prove the website is talking to your Supabase database. */
export default function SystemCheck() {
  const { business } = useBusiness()
  const [checks, setChecks] = useState<Check[] | null>(null)

  const run = useCallback(async () => {
    setChecks(null)
    const out: Check[] = [{ label: 'Signed in and business loaded', state: 'ok', detail: business.name }]
    try {
      const [cats, tpls, conn, logo, mika, sales, fin, perf, att, team, est] = await Promise.all([
        supabase.from('expense_categories').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
        supabase.from('checklist_templates').select('id', { count: 'exact', head: true }).eq('business_id', business.id),
        supabase.from('loyverse_connections').select('status').eq('business_id', business.id).maybeSingle(),
        supabase.storage.from('branding').list(business.id, { limit: 1 }),
        supabase.rpc('process_my_reminders'),
        supabase.rpc('sales_summary', { p_business: business.id, p_from: '2000-01-01', p_to: '2000-01-01' }),
        supabase.rpc('financial_summary', { p_business: business.id, p_from: '2000-01-01', p_to: '2000-01-01' }),
        supabase.rpc('product_performance', { p_business: business.id, p_from: '2000-01-01', p_to: '2000-01-01' }),
        supabase.rpc('my_app_role'),
        supabase.rpc('team_members', { p_business: business.id }),
        supabase.from('sales_cost_estimates').select('line_id', { head: true, count: 'exact' }).limit(1),
      ])
      if (cats.error) throw cats.error
      if (tpls.error) throw tpls.error
      if (conn.error) throw conn.error
      out.push({ label: 'Expense categories', state: (cats.count ?? 0) > 0 ? 'ok' : 'fail', detail: `${cats.count ?? 0} found` })
      out.push({ label: 'Operations checklists', state: (tpls.count ?? 0) > 0 ? 'ok' : 'fail', detail: `${tpls.count ?? 0} found` })
      out.push({ label: 'Logo storage (file 0009)', state: logo.error ? 'fail' : 'ok', detail: logo.error ? 'Not set up — run 0009_branding.sql' : 'Ready' })
      out.push({ label: 'Mika’s engine (file 0010)', state: mika.error ? 'fail' : 'ok', detail: mika.error ? 'Not set up: run 0010_personal_assistant.sql' : 'Ready' })
      out.push({ label: 'Sales engine (file 0012)', state: sales.error ? 'fail' : 'ok', detail: sales.error ? 'Not set up: run 0012_sales_engine.sql' : 'Ready' })
      out.push({ label: 'Profit, inventory & operations engine (file 0014)', state: fin.error ? 'fail' : 'ok', detail: fin.error ? 'Not set up: run 0014_finance_inventory_operations.sql' : 'Ready' })
      out.push({ label: 'Reports & notification settings (file 0015)', state: perf.error ? 'fail' : 'ok', detail: perf.error ? 'Not set up: run 0015_reports_notifications.sql' : 'Ready' })
      out.push({ label: 'Staff attendance (file 0016)', state: att.error ? 'fail' : 'ok', detail: att.error ? 'Not set up: run 0016_staff_attendance.sql' : 'Ready. The clock-in server also needs SUPABASE_SERVICE_ROLE_KEY in Vercel (see README).' })
      out.push({ label: 'Cafe Manager role & payroll (file 0017)', state: team.error ? 'fail' : 'ok', detail: team.error ? 'Not set up: run 0017_cafe_manager_payroll.sql' : 'Ready' })
      out.push({ label: 'Estimated costs (file 0018)', state: est.error ? 'fail' : 'ok', detail: est.error ? 'Not set up: run 0018_estimated_costs.sql' : 'Ready' })
      out.push({ label: 'Loyverse', state: conn.data?.status === 'connected' ? 'ok' : 'pending', detail: conn.data?.status === 'connected' ? 'Connected' : conn.data?.status === 'error' ? 'Needs attention (see above)' : 'Not connected' })
    } catch (err) {
      out.push({ label: 'Database queries', state: 'fail', detail: errorMessage(err) })
    }
    setChecks(out)
  }, [business.id, business.name])

  useEffect(() => { run() }, [run])

  return (
    <section className="card p-5 md:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl text-maroon">System check</h2>
          <p className="text-sm text-sepia">Live results from your Supabase database.</p>
        </div>
        <button className="btn-ghost" onClick={run}><RefreshCw className="h-4 w-4" /> Re-check</button>
      </div>
      <ul className="mt-3 divide-y divide-latte">
        {(checks ?? []).map((c) => (
          <li key={c.label} className="flex items-center gap-3 py-2 text-sm">
            {c.state === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0 text-leaf" />}
            {c.state === 'pending' && <CircleDashed className="h-4 w-4 shrink-0 text-caramel" />}
            {c.state === 'fail' && <XCircle className="h-4 w-4 shrink-0 text-alert" />}
            <span className="font-bold">{c.label}</span>
            <span className="ml-auto text-right text-sepia">{c.detail}</span>
          </li>
        ))}
        {!checks && <li className="py-2 text-sm text-sepia">Checking…</li>}
      </ul>
    </section>
  )
}
