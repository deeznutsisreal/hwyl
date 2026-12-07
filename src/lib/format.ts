export const TIMEZONE = 'Asia/Manila'

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

/** ₱1,234.50 — or null-safe "Not enough data" handled by callers. */
export function formatPeso(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return peso.format(Number(value))
}

/** Today's date in Manila as YYYY-MM-DD (matches the database's business_date). */
export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function formatManilaDateTime(now: Date): { date: string; time: string } {
  return {
    date: new Intl.DateTimeFormat('en-PH', { timeZone: TIMEZONE, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(now),
    time: new Intl.DateTimeFormat('en-PH', { timeZone: TIMEZONE, hour: 'numeric', minute: '2-digit' }).format(now),
  }
}

/** Day key (mon..sun) and HH:MM in Manila, for operating-hours checks. */
export function manilaDayAndTime(now: Date = new Date()): { day: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const hour = get('hour') === '24' ? '00' : get('hour')
  return { day: get('weekday').toLowerCase().slice(0, 3), hhmm: `${hour}:${get('minute')}` }
}

export function errorMessage(err: unknown): string {
  if (!err) return 'Something went wrong.'
  if (typeof err === 'string') return err
  if (typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message)
  return 'Something went wrong.'
}
