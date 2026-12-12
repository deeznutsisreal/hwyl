import { useState } from 'react'
import { Calculator, ChevronDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { emitDataChanged } from '../lib/events'
import { useBusiness } from '../business/BusinessProvider'
import { addDays } from '../sales/periods'

interface Check {
  fillable_lines: number; fillable_cost: number; lines_without_item_cost: number; items_without_cost: string[]; already_estimated: number; applied: number
}

/**
 * Admin-only: estimate the cost of past sales that Loyverse recorded with no cost,
 * using each item's CURRENT cost. Estimates are stored separately, never overwrite
 * Loyverse's numbers, are labelled "estimated" everywhere, and can be removed.
 */
export default function CostEstimates() {
  const { business } = useBusiness()
  const today = manilaToday()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(today.slice(0, 8) + '01')
  const [to, setTo] = useState(addDays(today, -1) < today.slice(0, 8) + '01' ? today : addDays(today, -1))
  const [check, setCheck] = useState<Check | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(apply: boolean) {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('estimate_missing_costs', { p_business: business.id, p_from: from, p_to: to, p_apply: apply })
    setBusy(false)
    if (error) {
      setMsg({ ok: false, text: /estimate_missing_costs|schema cache/.test(error.message) ? 'Run 0018_estimated_costs.sql in Supabase first.' : errorMessage(error) })
      return
    }
    const c = data as Check
    c.fillable_cost = Number(c.fillable_cost)
    if (apply) {
      setMsg({ ok: true, text: `Done: estimated the cost of ${c.applied} item${c.applied === 1 ? '' : 's'} sold. Profit for these dates is now shown, marked “estimated”.` })
      emitDataChanged()
      const { data: again } = await supabase.rpc('estimate_missing_costs', { p_business: business.id, p_from: from, p_to: to, p_apply: false })
      if (again) setCheck({ ...(again as Check), fillable_cost: Number((again as Check).fillable_cost) })
    } else setCheck(c)
  }
  async function clear() {
    if (!window.confirm('Remove all estimated costs in these dates? Profit for those days will show “Not enough data” again.')) return
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('clear_cost_estimates', { p_business: business.id, p_from: from, p_to: to })
    setBusy(false)
    if (error) { setMsg({ ok: false, text: errorMessage(error) }); return }
    setMsg({ ok: true, text: `Removed ${data} estimate${data === 1 ? '' : 's'}.` }); setCheck(null); emitDataChanged()
  }

  return (
    <section className="card p-4 print:hidden">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="flex min-w-0 items-center gap-2 font-display text-lg text-maroon"><Calculator className="h-5 w-5 shrink-0" /> Fill missing costs for past sales</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-sepia transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {!open && <p className="mt-1 text-sm text-sepia">For sales made before you entered item costs in Loyverse.</p>}
      {open && (
        <div className="mt-2 space-y-3 text-sm">
          <p className="text-roast">
            Loyverse saves an item’s cost on each receipt <b>at the moment of the sale</b>, so sales made before you entered costs have none.
            This estimates them using each item’s <b>current</b> cost × quantity sold. Loyverse’s own numbers are never changed, a real
            Loyverse cost always wins, and profit that includes estimates is labelled <b>“estimated”</b>. You can remove estimates any time.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div><label className="label" htmlFor="ce-from">From</label><input id="ce-from" type="date" className="input" value={from} max={to} onChange={(e) => { if (e.target.value) { setFrom(e.target.value); setCheck(null) } }} /></div>
            <div><label className="label" htmlFor="ce-to">To</label><input id="ce-to" type="date" className="input" value={to} min={from} max={today} onChange={(e) => { if (e.target.value) { setTo(e.target.value); setCheck(null) } }} /></div>
            <button className="btn-primary" disabled={busy} onClick={() => run(false)}>{busy && !check ? 'Checking…' : 'Check these dates'}</button>
          </div>
          {check && (
            <div className="space-y-2 rounded-xl bg-cream/70 p-3 text-roast" role="status">
              {check.fillable_lines > 0
                ? <p><b>{check.fillable_lines}</b> item{check.fillable_lines === 1 ? '' : 's'} sold had no cost and can be estimated, adding about <b>{formatPeso(check.fillable_cost)}</b> to cost of goods.</p>
                : <p>Nothing left to estimate in these dates.</p>}
              {check.already_estimated > 0 && <p>{check.already_estimated} already estimated.</p>}
              {check.lines_without_item_cost > 0 && (
                <p className="break-words">
                  <b>{check.lines_without_item_cost}</b> can’t be estimated because the item still has no cost in Loyverse
                  {check.items_without_cost.length > 0 && <>: {check.items_without_cost.join(', ')}</>}. Add their cost in Loyverse, wait for the next sync, then check again.
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {check.fillable_lines > 0 && <button className="btn-primary !py-1.5" disabled={busy} onClick={() => run(true)}>{busy ? 'Saving…' : `Estimate ${check.fillable_lines} item${check.fillable_lines === 1 ? '' : 's'}`}</button>}
                {check.already_estimated > 0 && <button className="btn-ghost border border-latte !py-1.5" disabled={busy} onClick={clear}>Remove estimates in these dates</button>}
              </div>
            </div>
          )}
          {msg && <p className={msg.ok ? 'text-leaf' : 'text-alert'} role="status">{msg.text}</p>}
          <p className="text-xs text-sepia">If an item’s cost has changed since those sales, the estimate will be a little off. If Loyverse later re-sends an edited receipt, that receipt’s estimate is dropped and can be filled again.</p>
        </div>
      )}
    </section>
  )
}
