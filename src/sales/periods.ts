import { manilaToday } from '../lib/format'

export type Preset = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'last_7' | 'this_month' | 'last_month' | 'last_30' | 'this_year' | 'custom'
export type Compare = 'previous' | 'last_year' | 'custom' | 'none'
export type Grain = 'day' | 'week' | 'month' | 'year'
export interface Range { from: string; to: string }

export const PRESETS: { value: Preset; label: string }[] = [
  { value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }, { value: 'this_week', label: 'This week' }, { value: 'last_week', label: 'Last week' },
  { value: 'last_7', label: 'Last 7 days' }, { value: 'this_month', label: 'This month' }, { value: 'last_month', label: 'Last month' },
  { value: 'last_30', label: 'Last 30 days' }, { value: 'this_year', label: 'This year' }, { value: 'custom', label: 'Custom dates…' },
]

export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
export const daysIn = (r: Range) => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86400000) + 1
const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)

export function presetRange(p: Preset, custom: Range): Range {
  const t = manilaToday()
  const [y, m] = t.split('-').map(Number)
  const dow = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7 // Monday = 0
  switch (p) {
    case 'today': return { from: t, to: t }
    case 'yesterday': return { from: addDays(t, -1), to: addDays(t, -1) }
    case 'this_week': return { from: addDays(t, -dow), to: t }
    case 'last_week': return { from: addDays(t, -dow - 7), to: addDays(t, -dow - 1) }
    case 'last_7': return { from: addDays(t, -6), to: t }
    case 'this_month': return { from: ymd(y, m - 1, 1), to: t }
    case 'last_month': return { from: ymd(y, m - 2, 1), to: ymd(y, m - 1, 0) }
    case 'last_30': return { from: addDays(t, -29), to: t }
    case 'this_year': return { from: `${y}-01-01`, to: t }
    default: return custom
  }
}

/** Same day-of-month, N months earlier (Mar 31 -> Feb 28). */
function shiftMonths(d: string, n: number) {
  const [y, m, day] = d.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return ymd(y, m - 1 + n, Math.min(day, last))
}
const lastDayOf = (d: string) => { const [y, m] = d.split('-').map(Number); return ymd(y, m, 0) }

/**
 * What to compare with. Calendar periods compare like with like:
 * this month so far vs the same days last month, this year so far vs the
 * same dates last year, this week vs last week. Other ranges compare with
 * the same number of days just before.
 */
export function compareRange(r: Range, c: Compare, custom: Range, preset?: Preset): Range | null {
  if (c === 'none') return null
  if (c === 'custom') return custom
  const yearBack = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4)}`.replace('-02-29', '-02-28')
  if (c === 'last_year') return { from: yearBack(r.from), to: yearBack(r.to) }
  if (preset === 'this_month') return { from: shiftMonths(r.from, -1), to: shiftMonths(r.to, -1) }
  if (preset === 'last_month') { const from = shiftMonths(r.from, -1); return { from, to: lastDayOf(from) } }
  if (preset === 'this_year') return { from: yearBack(r.from), to: yearBack(r.to) }
  if (preset === 'this_week' || preset === 'last_week') return { from: addDays(r.from, -7), to: addDays(r.to, -7) }
  const n = daysIn(r)
  return { from: addDays(r.from, -n), to: addDays(r.from, -1) }
}

export function autoGrain(r: Range): Grain {
  const n = daysIn(r)
  return n <= 45 ? 'day' : n <= 200 ? 'week' : n <= 1100 ? 'month' : 'year'
}

export function fmtRange(r: Range) {
  const f = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return r.from === r.to ? f(r.from) : `${f(r.from)} – ${f(r.to)}`
}

export function periodLabel(d: string, g: Grain) {
  const dt = new Date(d + 'T00:00:00Z')
  if (g === 'year') return String(dt.getUTCFullYear())
  if (g === 'month') return dt.toLocaleDateString('en-PH', { month: 'short', year: '2-digit', timeZone: 'UTC' })
  if (g === 'week') return 'Wk of ' + dt.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })
  return dt.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
