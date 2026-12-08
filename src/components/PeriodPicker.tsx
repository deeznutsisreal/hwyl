import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { PRESETS, compareRange, fmtRange, presetRange, type Compare, type Preset, type Range } from '../sales/periods'

export interface PeriodState { preset: Preset; custom: Range; compare: Compare; customCmp: Range }

export function usePeriod(initial: Preset = 'this_month', initialCompare: Compare = 'previous', initialCustom?: Range) {
  const [state, setState] = useState<PeriodState>(() => ({
    preset: initial,
    custom: initialCustom ?? presetRange(initial, { from: '', to: '' }),
    compare: initialCompare,
    customCmp: presetRange('last_month', { from: '', to: '' }),
  }))
  const range = presetRange(state.preset, state.custom)
  const cmp = compareRange(range, state.compare, state.customCmp, state.preset)
  return { state, setState, range, cmp }
}

const QUICK: Preset[] = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'last_30', 'this_year']

/** One row of period controls. Everything on the page follows the range chosen here. */
export default function PeriodPicker({ state, setState, range, cmp, showCompare = true }: ReturnType<typeof usePeriod> & { showCompare?: boolean }) {
  const set = (p: Partial<PeriodState>) => setState((s) => ({ ...s, ...p }))
  const valid = (r: Range) => r.from && r.to && r.from <= r.to
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Period">
        {QUICK.map((p) => (
          <button key={p} onClick={() => set({ preset: p })} aria-pressed={state.preset === p}
            className={`rounded-full border px-3 py-1 text-xs font-bold ${state.preset === p ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:border-caramel'}`}>
            {PRESETS.find((x) => x.value === p)?.label}
          </button>
        ))}
        <button onClick={() => set({ preset: 'custom', custom: range })} aria-pressed={state.preset === 'custom'}
          className={`flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${state.preset === 'custom' ? 'border-maroon bg-maroon text-cream' : 'border-dashed border-caramel bg-white text-roast'}`}>
          <CalendarDays className="h-3.5 w-3.5" /> Custom dates
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {state.preset === 'custom' && (
          <>
            <div><label className="label" htmlFor="pp-from">From</label>
              <input id="pp-from" type="date" className="input" value={state.custom.from} max={state.custom.to || undefined} onChange={(e) => e.target.value && set({ custom: { ...state.custom, from: e.target.value } })} /></div>
            <div><label className="label" htmlFor="pp-to">To</label>
              <input id="pp-to" type="date" className="input" value={state.custom.to} min={state.custom.from || undefined} onChange={(e) => e.target.value && set({ custom: { ...state.custom, to: e.target.value } })} /></div>
          </>
        )}
        {showCompare && <div>
          <label className="label" htmlFor="pp-cmp">Compare with</label>
          <select id="pp-cmp" className="input" value={state.compare} onChange={(e) => set({ compare: e.target.value as Compare })}>
            <option value="previous">Previous period</option>
            <option value="last_year">Same dates last year</option>
            <option value="custom">Other dates…</option>
            <option value="none">No comparison</option>
          </select>
        </div>}
        {showCompare && state.compare === 'custom' && (
          <>
            <div><label className="label" htmlFor="pp-cfrom">Compare from</label>
              <input id="pp-cfrom" type="date" className="input" value={state.customCmp.from} onChange={(e) => e.target.value && set({ customCmp: { ...state.customCmp, from: e.target.value } })} /></div>
            <div><label className="label" htmlFor="pp-cto">Compare to</label>
              <input id="pp-cto" type="date" className="input" value={state.customCmp.to} onChange={(e) => e.target.value && set({ customCmp: { ...state.customCmp, to: e.target.value } })} /></div>
          </>
        )}
        <div className="ml-auto text-right text-sm">
          <div className="font-bold text-espresso" data-testid="period-label">{valid(range) ? fmtRange(range) : 'Choose valid dates'}</div>
          {showCompare && cmp && valid(cmp) && <div className="text-xs text-sepia">vs {fmtRange(cmp)}</div>}
        </div>
      </div>
    </div>
  )
}
