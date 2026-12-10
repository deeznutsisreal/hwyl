/**
 * HWYL team server: Vercel Function at /api/team
 *
 * Lets an Admin (owner/manager) create and remove Cafe Manager logins.
 * Creating a login needs Supabase's Auth admin API (service-role key), so it
 * runs here on the server, never in the browser. Every action re-checks in
 * the database that the caller is an Admin of the café.
 *
 * Actions (POST JSON { action, ... }), caller's Supabase access token required:
 *   create_cafe_manager { email, password }
 *   reset_cafe_manager_password { user_id, password }
 *   remove_cafe_manager { user_id }
 */

declare const process: { env: Record<string, string | undefined> }
type Env = Record<string, string | undefined>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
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

export async function handle(request: Request, env: Env, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'POST') return json(405, { ok: false, message: 'Use POST.' })
  const supabaseUrl = cleanUrl(env.SUPABASE_URL ?? env.VITE_SUPABASE_URL)
  const serviceKey = clean(env.SUPABASE_SERVICE_ROLE_KEY)
  if (!supabaseUrl || !serviceKey) return json(503, { ok: false, code: 'server_not_configured', message: 'The server key isn’t set up yet. Add SUPABASE_SERVICE_ROLE_KEY in Vercel (see the README).' })

  const auth = request.headers.get('authorization') ?? ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return json(401, { ok: false, message: 'Please sign in again.' })

  let body: Record<string, unknown>
  try {
    const text = await request.text()
    if (text.length > 4096) return json(413, { ok: false, message: 'Request too large.' })
    body = text ? JSON.parse(text) : {}
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('bad')
  } catch { return json(400, { ok: false, message: 'Bad request.' }) }

  const sh: Record<string, string> = { apikey: serviceKey, 'content-type': 'application/json' }
  if (serviceKey.startsWith('eyJ')) sh.authorization = `Bearer ${serviceKey}`

  const who = await fetchImpl(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: serviceKey, authorization: `Bearer ${token}` } })
  if (!who.ok) return json(401, { ok: false, message: 'Your sign-in has expired. Please sign in again.' })
  const actor = ((await who.json()) as { id?: string }).id
  if (!actor || !UUID.test(actor)) return json(401, { ok: false, message: 'Please sign in again.' })

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const r = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/${fn}`, { method: 'POST', headers: sh, body: JSON.stringify(args) })
    const t = await r.text()
    let data: unknown = null
    try { data = t ? JSON.parse(t) : null } catch { data = t }
    return { ok: r.ok, data }
  }
  const msg = (d: unknown) => (d && typeof d === 'object' && 'message' in d ? String((d as { message: unknown }).message) : 'Database error.')
  const admin = (path: string, method: string, payload?: unknown) =>
    fetchImpl(`${supabaseUrl}/auth/v1/admin/users${path}`, { method, headers: sh, body: payload === undefined ? undefined : JSON.stringify(payload) })

  // Is the caller an Admin? (checked in the database)
  const ctx = await rpc('team_admin_business', { p_actor: actor })
  if (!ctx.ok) return json(500, { ok: false, message: msg(ctx.data) })
  const business = typeof ctx.data === 'string' && UUID.test(ctx.data) ? ctx.data : null
  if (!business) return json(403, { ok: false, code: 'forbidden', message: 'Only an Admin can manage the team.' })

  const action = String(body.action ?? '')
  const password = String(body.password ?? '')
  const pwOk = password.length >= 8 && password.length <= 72

  if (action === 'create_cafe_manager') {
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!EMAIL.test(email) || email.length > 254) return json(400, { ok: false, message: 'Enter a valid email address.' })
    if (!pwOk) return json(400, { ok: false, message: 'The password must be 8 to 72 characters.' })
    const created = await admin('', 'POST', { email, password, email_confirm: true, user_metadata: { hwyl_role: 'cafe_manager' } })
    const c = (await created.json().catch(() => ({}))) as { id?: string; msg?: string; message?: string; error_code?: string }
    if (!created.ok || !c.id) {
      const m = `${c.msg ?? c.message ?? ''} ${c.error_code ?? ''}`
      if (/already|exists|registered/i.test(m)) return json(409, { ok: false, message: 'That email already has an account. Use a different email.' })
      return json(502, { ok: false, message: `Couldn’t create the login: ${m.trim() || created.status}` })
    }
    const add = await rpc('add_cafe_manager', { p_business: business, p_user: c.id, p_actor: actor })
    if (!add.ok) { await admin(`/${c.id}`, 'DELETE'); return json(409, { ok: false, message: msg(add.data) }) }
    return json(200, { ok: true, message: `Cafe Manager login created for ${email}.` })
  }

  const userId = String(body.user_id ?? '')
  if (!UUID.test(userId)) return json(400, { ok: false, message: 'Choose a team member.' })
  if (userId === actor) return json(400, { ok: false, message: 'You can’t change your own login here.' })

  if (action === 'reset_cafe_manager_password') {
    if (!pwOk) return json(400, { ok: false, message: 'The password must be 8 to 72 characters.' })
    // only for Cafe Managers of this café: confirm via the team list as the caller
    const list = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/team_members`, {
      method: 'POST', headers: { apikey: serviceKey, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_business: business }),
    })
    const rows = (await list.json().catch(() => [])) as { user_id: string; role: string }[]
    if (!list.ok || !Array.isArray(rows) || !rows.some((r) => r.user_id === userId && r.role === 'cafe_manager')) return json(403, { ok: false, message: 'That person isn’t a Cafe Manager here.' })
    const r = await admin(`/${userId}`, 'PUT', { password })
    if (!r.ok) return json(502, { ok: false, message: 'Couldn’t change the password. Please try again.' })
    return json(200, { ok: true, message: 'New password set.' })
  }

  if (action === 'remove_cafe_manager') {
    const rm = await rpc('remove_cafe_manager', { p_business: business, p_user: userId, p_actor: actor })
    if (!rm.ok) return json(409, { ok: false, message: msg(rm.data) })
    if (rm.data === true) await admin(`/${userId}`, 'DELETE')
    return json(200, { ok: true, message: 'Cafe Manager removed. They can no longer sign in.' })
  }

  return json(400, { ok: false, message: 'Unknown action.' })
}

export function POST(request: Request): Promise<Response> { return handle(request, process.env) }
export function GET(): Response { return json(405, { ok: false, message: 'Use POST.' }) }
