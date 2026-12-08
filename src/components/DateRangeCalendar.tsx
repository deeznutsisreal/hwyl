import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatPeso, manilaToday } from '../lib/format'

export interface DayStat { net_sales: number; transactions: number; expenses: number; refunds?: number }
export interface DateRange { from: string; to: string }

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
const order = (a: string, b: string): DateRange => (a <= b ? { from: a, to: b } : { from: b, to: a })
const inRange = (d: string, r?: DateRange | null) => !!r && d >= r.from && d <= r.to
const tiny = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}K` : `${Math.round(v)}`)
const compact = (v: number) => (Math.abs(v) >= 10000 ? `₱${(v / 1000).toFixed(1)}K` : `₱${Math.round(v).toLocaleString('en-PH')}`)
const longDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/**
 * Month calendar with daily sales, hover summaries and range selection.
 *  - click a day = that day
 *  - press and drag (mouse or finger) = a range
 *  - "Wk" button = that whole week; month title button = whole month
 *  - Shift+click extends the current selection (keyboard: Enter/Space on a day)
 * `editing` decides whether gestures change the main period or the comparison.
 */
export default function DateRangeCalendar({ month, onMonthChange, days, selection, compare, editing, onSelect, loading }: {
  month: string // YYYY-MM
  onMonthChange: (m: string) => void
  days: Record<string, DayStat>
  selection: DateRange
  compare?: DateRange | null
  editing: 'primary' | 'compare'
  onSelect: (r: DateRange, which: 'primary' | 'compare') => void
  loading?: boolean
}) {
  const today = manilaToday()
  const [y, m] = month.split('-').map(Number)
  const first = ymd(y, m - 1, 1)
  const lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7
  const gridStart = addDays(first, -lead)
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const rows = Array.from({ length: 6 }, (_, r) => cells.slice(r * 7, r * 7 + 7)).filter((row) => row.some((d) => d.slice(0, 7) === month))

  const [drag, setDrag] = useState<{ anchor: string; end: string } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const pending = drag ? order(drag.anchor, drag.end) : null

  const max = useMemo(() => Math.max(1, ...Object.entries(days).filter(([d]) => d.slice(0, 7) === month).map(([, s]) => s.net_sales)), [days, month])

  const dateAt = (x: number, yy: number) => (document.elementFromPoint(x, yy) as HTMLElement | null)?.closest<HTMLElement>('[data-date]')?.dataset.date

  function down(e: RPointerEvent<HTMLDivElement>) {
    const d = dateAt(e.clientX, e.clientY)
    if (!d || e.button > 0) return
    if (e.shiftKey) {
      const cur = editing === 'primary' ? selection : compare ?? selection
      onSelect(order(cur.from, d), editing)
      return
    }
    grid.current?.setPointerCapture(e.pointerId)
    setDrag({ anchor: d, end: d })
  }
  function move(e: RPointerEvent<HTMLDivElement>) {
    const d = dateAt(e.clientX, e.clientY)
    if (d) setHover(d)
    if (drag && d && d !== drag.end) setDrag({ ...drag, end: d })
  }
  function up() {
    if (drag) onSelect(order(drag.anchor, drag.end), editing)
    setDrag(null)
  }
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => e.key === 'Escape' && setDrag(null)
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [])

  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    onMonthChange(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  const monthName = new Date(first + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', timeZone: 'UTC' })
  const years = Array.from({ length: 6 }, (_, i) => Number(today.slice(0, 4)) - 4 + i)
  const hoverStat = hover ? days[hover] : undefined
  const active = editing === 'primary' ? 'bg-maroon text-cream' : 'bg-caramel text-white'

  return (
    <div className="select-none">
      <div className="mb-2 flex flex-wrap items-center gap-1">
        <button className="btn-ghost !px-2" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft className="h-5 w-5" /></button>
        <button className="rounded-lg px-2 py-1 font-display text-lg text-espresso hover:bg-latte/60" title="Select the whole month"
          onClick={() => onSelect({ from: first, to: ymd(y, m, 0) }, editing)}>{monthName}</button>
        <select className="rounded-lg border border-latte bg-white px-2 py-1 text-sm" value={y} aria-label="Year"
          onChange={(e) => onMonthChange(`${e.target.value}-${String(m).padStart(2, '0')}`)}>
          {years.map((yy) => <option key={yy} value={yy}>{yy}</option>)}
        </select>
        <button className="btn-ghost !px-2" onClick={() => shift(1)} aria-label="Next month"><ChevronRight className="h-5 w-5" /></button>
        <button className="btn-ghost ml-auto !px-2 !py-1 text-xs" onClick={() => onMonthChange(today.slice(0, 7))}>This month</button>
        {loading && <span className="text-xs text-sepia">loading…</span>}
      </div>

      <div className="grid grid-cols-[36px_repeat(7,minmax(0,1fr))] gap-1 text-center text-[11px] font-bold uppercase text-sepia">
        <span />
        {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
      </div>

      <div
        ref={grid}
        className="mt-1 space-y-1"
        style={{ touchAction: 'none' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
        role="grid"
        aria-label={`${monthName} ${y}. Click a day, or press and drag across days to choose a range.`}
      >
        {rows.map((row) => (
          <div key={row[0]} className="grid grid-cols-[36px_repeat(7,minmax(0,1fr))] gap-1" role="row">
            <button
              className="rounded-lg text-[10px] font-bold text-sepia hover:bg-latte/60"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelect({ from: row[0], to: row[6] }, editing)}
              title="Select this week (Mon–Sun)"
              aria-label={`Select week of ${row[0]}`}
            >Wk</button>
            {row.map((d) => {
              const s = days[d]
              const outside = d.slice(0, 7) !== month
              const future = d > today
              const net = s?.net_sales ?? 0
              const inSel = pending && editing === 'primary' ? inRange(d, pending) : inRange(d, selection)
              const inCmp = pending && editing === 'compare' ? inRange(d, pending) : inRange(d, compare)
              const rangeNow = pending && editing === 'primary' ? pending : selection
              const isEnd = inSel && (d === rangeNow.from || d === rangeNow.to)
              const intensity = net > 0 ? 0.12 + 0.55 * (net / max) : 0
              return (
                <div
                  key={d}
                  role="gridcell"
                  tabIndex={0}
                  data-date={d}
                  aria-selected={inSel}
                  aria-label={`${longDate(d)}: ${s ? `${formatPeso(net)} net sales, ${s.transactions} transactions` : 'no sales'}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(e.shiftKey ? order((editing === 'primary' ? selection : compare ?? selection).from, d) : { from: d, to: d }, editing) }
                  }}
                  className={`relative flex h-14 cursor-pointer flex-col justify-between overflow-hidden rounded-lg border p-1 text-left transition sm:h-16
                    ${outside ? 'opacity-40' : ''} ${future ? 'text-sepia/50' : ''}
                    ${isEnd ? `${active} border-transparent` : inSel ? 'border-maroon/40 bg-maroon/15' : 'border-latte bg-white hover:border-caramel'}
                    ${inCmp && !inSel ? 'border-dashed border-caramel bg-amber/15' : ''} ${inCmp && inSel ? 'ring-2 ring-caramel ring-offset-1' : ''}
                    ${d === today ? 'outline outline-2 outline-offset-1 outline-leaf' : ''}`}
                >
                  {!isEnd && !inSel && net > 0 && <span className="pointer-events-none absolute inset-0" style={{ background: `rgba(122, 82, 48, ${intensity})` }} />}
                  <span className="relative text-xs font-bold">{Number(d.slice(8))}</span>
                  {net !== 0 && <span className={`relative truncate text-[10px] font-bold tabular-nums max-[359px]:hidden ${isEnd ? '' : 'text-espresso'}`}><span className="sm:hidden">{tiny(net)}</span><span className="hidden sm:inline">{compact(net)}</span></span>}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div className="mt-2 min-h-[2.5rem] rounded-xl bg-cream/70 px-3 py-1.5 text-xs text-espresso/80" aria-live="polite">
        {hover ? (
          <>
            <b className="text-espresso">{longDate(hover)}</b><br />
            {hoverStat && (hoverStat.net_sales !== 0 || hoverStat.transactions > 0)
              ? <>Net sales <b>{formatPeso(hoverStat.net_sales)}</b> · {hoverStat.transactions} transaction{hoverStat.transactions === 1 ? '' : 's'}{hoverStat.expenses ? <> · expenses {formatPeso(hoverStat.expenses)}</> : null}</>
              : hover > today ? 'In the future' : <>No sales recorded{hoverStat?.expenses ? <> · expenses {formatPeso(hoverStat.expenses)}</> : null}</>}
          </>
        ) : (
          <span className="text-sepia">Hover a day for its summary. Click a day, or <b>press and drag</b> across days to select a range. On a phone, touch and slide. Shading = net sales.</span>
        )}
      </div>
    </div>
  )
}
