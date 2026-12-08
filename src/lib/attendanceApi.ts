import { supabase } from './supabase'

/**
 * Calls the attendance server (/api/attendance, a Vercel Function).
 * The browser never sends an IP address: the server reads it from Vercel.
 */
export interface AttendanceResult {
  ok: boolean
  code?: string
  message?: string
  action?: 'clock_in' | 'clock_out'
  at?: string
  clock_in?: string
  work_date?: string
  status?: string
  replayed?: boolean
  // network_check
  restricted?: boolean
  detected?: boolean
  allowed?: boolean
  in_list?: boolean
  ip?: string | null
}

/** Thrown only when the server couldn't be reached (safe to retry with the same request id). */
export class AttendanceNetworkError extends Error {}

export async function callAttendance(action: string, payload: Record<string, unknown> = {}): Promise<AttendanceResult> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, code: 'signed_out', message: 'Please sign in again.' }
  let res: Response
  try {
    res = await fetch('/api/attendance', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...payload }),
    })
  } catch {
    throw new AttendanceNetworkError('Couldn’t reach the server. Check your connection and try again.')
  }
  const text = await res.text()
  try {
    return JSON.parse(text) as AttendanceResult
  } catch {
    // e.g. 404 HTML when /api isn't deployed (local preview) or a gateway error
    return {
      ok: false, code: 'server_unavailable',
      message: res.status === 404
        ? 'The attendance server isn’t available here. It runs on the deployed Vercel site (see README: Staff attendance).'
        : `The attendance server didn’t answer properly (${res.status}). Please try again.`,
    }
  }
}

/* ---------- Manila time helpers (timestamps are stored in UTC) ---------- */
const TZ = 'Asia/Manila'
export const manilaTime = (ts: string | null | undefined) =>
  ts ? new Date(ts).toLocaleTimeString('en-PH', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '–'
export const manilaDateTime = (ts: string | null | undefined) =>
  ts ? new Date(ts).toLocaleString('en-PH', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–'
export const manilaDay = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { ...opts, timeZone: 'UTC' })
/** For <input type="datetime-local">: UTC timestamp → "YYYY-MM-DDTHH:mm" in Manila. */
export const toManilaInput = (ts: string | null | undefined) =>
  ts ? new Date(new Date(ts).getTime() + 8 * 3_600_000).toISOString().slice(0, 16) : ''
/** "YYYY-MM-DDTHH:mm" typed in Manila time → UTC ISO timestamp. */
export const fromManilaInput = (v: string) => (v ? new Date(`${v}:00+08:00`).toISOString() : null)
export const durationText = (from: string, to: string | null | undefined = undefined) => {
  const ms = (to ? Date.parse(to) : Date.now()) - Date.parse(from)
  if (!(ms >= 0)) return ''
  const m = Math.floor(ms / 60_000)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}
