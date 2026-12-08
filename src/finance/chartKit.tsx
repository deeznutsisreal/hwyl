import { formatPeso } from '../lib/format'

/** Shared chart styling (validated palette: ink text, recessive grid, fixed series order). */
export const INK = '#2a1612', MUTED = '#7a5230', GRID = '#eadfcc'
export const SERIES = { first: '#a8414a', second: '#c28a2e', third: '#3a72b5' }
export const GAIN = '#4f6b3a', LOSS = '#c0462f'

export const axisPeso = (max: number) => (v: number) => {
  if (v === 0) return '₱0'
  const a = Math.abs(v)
  const body = Math.abs(max) >= 10_000 ? `${+(a / 1000).toFixed(1)}K` : Math.round(a).toLocaleString('en-PH')
  return `${v < 0 ? '−' : ''}₱${body}`
}

export const legendText = (v: string) => <span style={{ color: INK }}>{v}</span>

/** Numbers from PostgREST can arrive as strings: turn numeric strings into numbers. */
export const num = <T,>(o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v])) as T

export function ChartTip({ active, payload, label, unit = 'peso' }: {
  active?: boolean; label?: string; unit?: 'peso' | 'pct'
  payload?: { name: string; value: number | null; color: string }[]
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-latte bg-white px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <div className="mb-1 font-bold text-espresso">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-espresso/80"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
          <span className="font-bold tabular-nums text-espresso">
            {p.value === null || p.value === undefined ? 'Not enough data' : unit === 'pct' ? `${p.value.toFixed(1)}%` : formatPeso(p.value)}
          </span>
        </div>
      ))}
    </div>
  )
}
