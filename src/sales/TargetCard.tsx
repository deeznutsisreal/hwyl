import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Target } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { useDataChanged } from '../lib/events'
import { Modal } from '../components/Modal'
import { Spinner } from '../components/States'

const monthStart = (d: string) => d.slice(0, 8) + '01'
const monthEnd = (d: string) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }
const shiftMonth = (d: string, n: number) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10) }
const monthName = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** This month's net-sales target vs actual, with pace. Targets are set per month. */
export default function TargetCard() {
  const { business, role } = useBusiness()
  const { user } = useAuth()
  const today = manilaToday()
  const start = monthStart(today), end = monthEnd(today)
  const [target, setTarget] = useState<number | null | undefined>(undefined)
  const [actual, setActual] = useState(0)
  const [open, setOpen] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth(start, i - 1))

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      supabase.from('sales_targets').select('target_amount').eq('business_id', business.id).eq('period_type', 'monthly').eq('metric', 'net_sales').eq('period_start', start).maybeSingle(),
      supabase.rpc('sales_summary', { p_business: business.id, p_from: start, p_to: today }),
    ])
    setTarget(t.data ? Number(t.data.target_amount) : null)
    setActual(Number(((s.data ?? []) as { net_sales: number }[])[0]?.net_sales ?? 0))
  }, [business.id, start, today])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  async function openEditor() {
    const { data } = await supabase.from('sales_targets').select('period_start, target_amount').eq('business_id', business.id).eq('period_type', 'monthly').eq('metric', 'net_sales').in('period_start', months)
    setDrafts(Object.fromEntries((data ?? []).map((r) => [r.period_start, String(Number(r.target_amount))])))
    setError(null); setOpen(true)
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const rows = months.filter((m) => drafts[m]?.trim()).map((m) => ({
        business_id: business.id, period_type: 'monthly', period_start: m, period_end: monthEnd(m), metric: 'net_sales',
        target_amount: Number(drafts[m].replace(/[,₱\s]/g, '')), created_by: user?.id,
      }))
      if (rows.some((r) => !Number.isFinite(r.target_amount) || r.target_amount < 0)) throw new Error('Targets must be numbers.')
      if (rows.length) {
        const { error } = await supabase.from('sales_targets').upsert(rows, { onConflict: 'business_id,period_type,period_start,metric' })
        if (error) throw error
      }
      const cleared = months.filter((m) => drafts[m] !== undefined && !drafts[m].trim())
      if (cleared.length) {
        const { error } = await supabase.from('sales_targets').delete().eq('business_id', business.id).eq('period_type', 'monthly').eq('metric', 'net_sales').in('period_start', cleared)
        if (error) throw error
      }
      setOpen(false); load()
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  const daysInMonth = Number(end.slice(8)), dayNo = Number(today.slice(8))
  const pct = target ? Math.round((actual / target) * 100) : null
  const expected = target ? (target * dayNo) / daysInMonth : null
  const ahead = expected !== null ? actual - expected : null

  return (
    <section className="card flex flex-wrap items-center gap-4 p-4">
      <Target className="h-8 w-8 shrink-0 text-maroon" />
      <div className="min-w-[200px] flex-1">
        <div className="text-xs font-bold uppercase tracking-wide text-sepia">{monthName(start)} · net sales target</div>
        {target === undefined ? <div className="text-sm text-sepia">…</div> : target === null ? (
          <div className="text-sm text-espresso/80">No target set for this month. So far: <b>{formatPeso(actual)}</b>.</div>
        ) : (
          <>
            <div className="mt-1 flex items-baseline gap-2"><span className="font-display text-2xl text-espresso">{formatPeso(actual)}</span><span className="text-sm text-sepia">of {formatPeso(target)} ({pct}%)</span></div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-latte/60">
              <div className="h-full rounded-full bg-maroon" style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
            </div>
            <div className="mt-1 text-xs text-sepia">
              Day {dayNo} of {daysInMonth}. At this point you’d expect {formatPeso(expected!)}, so you’re{' '}
              <b className={ahead! >= 0 ? 'text-leaf' : 'text-alert'}>{ahead! >= 0 ? `${formatPeso(ahead!)} ahead` : `${formatPeso(-ahead!)} behind`}</b>.
              {' '}Remaining: {formatPeso(Math.max(0, target - actual))} over {daysInMonth - dayNo + 1} day{daysInMonth - dayNo ? 's' : ''} (≈ {formatPeso(Math.max(0, target - actual) / Math.max(1, daysInMonth - dayNo + 1))}/day).
            </div>
          </>
        )}
      </div>
      {role !== 'staff' && <button className="btn-ghost border border-latte" onClick={openEditor}>Set targets</button>}
      <Modal open={open} onClose={() => setOpen(false)} title="Monthly net sales targets">
        <form onSubmit={save} className="space-y-3">
          <p className="text-sm text-sepia">Leave a month blank for no target. Targets are compared with net sales (after discounts and refunds).</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {months.map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <span className={`w-32 shrink-0 ${m === start ? 'font-bold text-maroon' : ''}`}>{monthName(m)}</span>
                <input className="input" inputMode="decimal" placeholder="₱" value={drafts[m] ?? ''} onChange={(e) => setDrafts({ ...drafts, [m]: e.target.value })} />
              </label>
            ))}
          </div>
          {error && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-latte pt-3"><button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save targets</button></div>
        </form>
      </Modal>
    </section>
  )
}
