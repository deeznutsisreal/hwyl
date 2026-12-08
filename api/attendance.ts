/**
 * HWYL attendance server: Vercel Function at /api/attendance
 *
 * Why a Vercel Function: Vercel overwrites the X-Forwarded-For header on
 * every request and does not forward IPs supplied by the caller (documented
 * to prevent IP spoofing). So the client IP read HERE is trustworthy, and the
 * café-network check can be enforced. The browser never sends an IP, and any
 * IP-looking value in the request body is ignored.
 *
 * Every request must carry the signed-in person's Supabase access token.
 * Database writes go through server-only SQL functions (file 0016) using the
 * service-role key, which lives only in Vercel's server environment
 * (SUPABASE_SERVICE_ROLE_KEY, never a VITE_ variable).
 *
 * Actions (POST JSON { action, ... }):
 *   network_check                       → is this device on the café network?
 *   clock_in | clock_out  { request_id } → staff only; request_id makes retries safe
 *   create_login   { employee_id, email, password }   → owner/manager only
 *   reset_password { employee_id, password }          → owner/manager only
 *   remove_login   { employee_id }                    → owner/manager only
 */

declare const process: { env: Record<string, string | undefined> }

type Env = Record<string, string | undefined>
type Fetch = typeof fetch

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6 = /^[0-9a-f:]+(%[0-9a-z]+)?$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

function clean(raw: string | undefined): string {
  let v = (raw ?? '').trim()
  if (/^[A-Z_]+=/.test(v)) v = v.slice(v.indexOf('=') + 1).trim()
  return v.replace(/^["']|["']$/g, '').trim()
}
function cleanUrl(raw: string | undefined): string {
  const v = clean(raw)
  if (!v) return ''
  try { return new URL(v.startsWith('http') ? v : `https://${v}`).origin } catch { return '' }
}

/**
 * The client's public IP, ONLY when it comes from Vercel's own edge.
 * Returns null (= "can't be determined reliably") when:
 *  - not running on Vercel (VERCEL=1 is set by Vercel itself),
 *  - the header is missing, holds more than one address, or isn't an IP,
 *  - Vercel's two copies of the header disagree (something rewrote one).
 */
export function trustedClientIp(headers: Headers, env: Env): string | null {
  if (env.VERCEL !== '1') return null
  if (!headers.get('x-vercel-id')) return null
  const xff = (headers.get('x-forwarded-for') ?? '').trim()
  if (!xff || xff.includes(',')) return null
  const ip = xff.replace(/^\[|\]$/g, '')
  if (!(IPV4.test(ip) || (ip.includes(':') && IPV6.test(ip)))) return null
  const vff = headers.get('x-vercel-forwarded-for')
  if (vff !== null && vff.trim().replace(/^\[|\]$/g, '') !== ip) return null
  return ip
}

export async function handle(request: Request, env: Env, fetchImpl: Fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, message: 'Use POST.' })

  const supabaseUrl = cleanUrl(env.SUPABASE_URL ?? env.VITE_SUPABASE_URL)
  const serviceKey = clean(env.SUPABASE_SERVICE_ROLE_KEY)
  if (!supabaseUrl || !serviceKey) {
    // Fail closed: without the server key nothing can be recorded.
    return json(503, { ok: false, code: 'server_not_configured', message: 'Attendance isn’t set up on the server yet. Ask the owner to add SUPABASE_SERVICE_ROLE_KEY in Vercel (see the README).' })
  }

  const auth = request.headers.get('authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return json(401, { ok: false, code: 'signed_out', message: 'Please sign in again.' })

  let body: Record<string, unknown>
  try {
    const text = await request.text()
    if (text.length > 4096) return json(413, { ok: false, message: 'Request too large.' })
    body = text ? JSON.parse(text) : {}
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('bad')
  } catch {
    return json(400, { ok: false, code: 'bad_request', message: 'Bad request.' })
  }

  const serviceHeaders: Record<string, string> = { apikey: serviceKey, 'content-type': 'application/json' }
  if (serviceKey.startsWith('eyJ')) serviceHeaders.authorization = `Bearer ${serviceKey}` // legacy JWT keys; new sb_secret_ keys use apikey only

  // 1. Who is this? (Supabase checks the token signature and expiry)
  const who = await fetchImpl(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: serviceKey, authorization: `Bearer ${token}` } })
  if (!who.ok) return json(401, { ok: false, code: 'signed_out', message: 'Your sign-in has expired. Please sign in again.' })
  const user = (await who.json()) as { id?: string }
  if (!user.id || !UUID.test(user.id)) return json(401, { ok: false, code: 'signed_out', message: 'Please sign in again.' })

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const r = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: serviceHeaders, body: JSON.stringify(args) })
    const text = await r.text()
    let data: unknown = null
    try { data = text ? JSON.parse(text) : null } catch { data = text }
    return { ok: r.ok, status: r.status, data }
  }
  const dbMessage = (d: unknown) => (d && typeof d === 'object' && 'message' in d ? String((d as { message: unknown }).message) : 'Database error.')
  const admin = (path: string, method: string, payload?: unknown) =>
    fetchImpl(`${supabaseUrl}/auth/v1/admin/users${path}`, { method, headers: serviceHeaders, body: payload === undefined ? undefined : JSON.stringify(payload) })

  const action = String(body.action ?? '')
  const ip = trustedClientIp(request.headers, env)

  // ---------------- staff + managers ----------------
  if (action === 'network_check') {
    const r = await rpc('attendance_network_check', { p_user: user.id, p_ip: ip })
    if (!r.ok) return json(500, { ok: false, message: dbMessage(r.data) })
    return json(200, r.data)
  }

  if (action === 'clock_in' || action === 'clock_out') {
    const requestId = String(body.request_id ?? '')
    if (!UUID.test(requestId)) return json(400, { ok: false, code: 'bad_request', message: 'Please try again.' })
    const r = await rpc('attendance_clock', { p_user: user.id, p_action: action, p_ip: ip, p_request_id: requestId })
    if (!r.ok) return json(500, { ok: false, message: dbMessage(r.data) })
    return json(200, r.data)
  }

  // ---------------- owner / manager: staff logins ----------------
  if (action === 'create_login' || action === 'reset_password' || action === 'remove_login') {
    const employeeId = String(body.employee_id ?? '')
    if (!UUID.test(employeeId)) return json(400, { ok: false, message: 'Choose a staff member.' })
    const ctx = await rpc('staff_login_context', { p_employee: employeeId, p_actor: user.id })
    if (!ctx.ok) return json(500, { ok: false, message: dbMessage(ctx.data) })
    const emp = ctx.data as { user_id: string | null; full_name: string; active: boolean } | null
    if (!emp) return json(403, { ok: false, code: 'forbidden', message: 'Only the owner or a manager can manage staff logins.' })

    const password = String(body.password ?? '')
    const passwordOk = password.length >= 8 && password.length <= 72

    if (action === 'create_login') {
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!EMAIL.test(email) || email.length > 254) return json(400, { ok: false, message: 'Enter a valid email address for the login.' })
      if (!passwordOk) return json(400, { ok: false, message: 'The password must be 8 to 72 characters.' })
      if (emp.user_id) return json(409, { ok: false, message: `${emp.full_name} already has a login.` })
      if (!emp.active) return json(409, { ok: false, message: `${emp.full_name} isn’t an active staff member.` })
      const created = await admin('', 'POST', { email, password, email_confirm: true, user_metadata: { hwyl_staff: true } })
      const cdata = (await created.json().catch(() => ({}))) as { id?: string; msg?: string; message?: string; error_code?: string }
      if (!created.ok || !cdata.id) {
        const m = `${cdata.msg ?? cdata.message ?? ''} ${cdata.error_code ?? ''}`
        if (/already|exists|registered/i.test(m)) return json(409, { ok: false, message: 'That email already has an account. Use a different email for this staff login.' })
        return json(502, { ok: false, message: `Couldn’t create the login: ${m.trim() || created.status}` })
      }
      const link = await rpc('link_staff_login', { p_employee: employeeId, p_user: cdata.id, p_email: email, p_actor: user.id })
      if (!link.ok) {
        await admin(`/${cdata.id}`, 'DELETE') // undo, so no orphan login is left behind
        return json(409, { ok: false, message: dbMessage(link.data) })
      }
      return json(200, { ok: true, message: `Login created for ${emp.full_name}.` })
    }

    if (action === 'reset_password') {
      if (!emp.user_id) return json(409, { ok: false, message: `${emp.full_name} doesn’t have a login yet.` })
      if (!passwordOk) return json(400, { ok: false, message: 'The password must be 8 to 72 characters.' })
      const r = await admin(`/${emp.user_id}`, 'PUT', { password })
      if (!r.ok) return json(502, { ok: false, message: 'Couldn’t change the password. Please try again.' })
      return json(200, { ok: true, message: `New password set for ${emp.full_name}.` })
    }

    // remove_login
    if (!emp.user_id) return json(200, { ok: true, message: 'No login to remove.' })
    const un = await rpc('unlink_staff_login', { p_employee: employeeId, p_actor: user.id })
    if (!un.ok) return json(500, { ok: false, message: dbMessage(un.data) })
    const oldUser = typeof un.data === 'string' ? un.data : null
    if (oldUser && UUID.test(oldUser)) await admin(`/${oldUser}`, 'DELETE')
    return json(200, { ok: true, message: `${emp.full_name} can no longer sign in. Their attendance history is kept.` })
  }

  return json(400, { ok: false, code: 'bad_request', message: 'Unknown action.' })
}

export function POST(request: Request): Promise<Response> {
  return handle(request, process.env)
}
export function GET(): Response {
  return json(405, { ok: false, message: 'Use POST.' })
}
