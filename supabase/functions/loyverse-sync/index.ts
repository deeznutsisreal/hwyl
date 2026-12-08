// =====================================================================
// HWYL — Loyverse sync (Supabase Edge Function: "loyverse-sync")
//
// Runs on Supabase's servers, never in the browser. It is the ONLY place
// your Loyverse access token is used. The website can ask it to connect,
// test, sync or disconnect; it can never read the token back.
//
// Triggered by:
//   * the website (signed-in owner/manager)        -> connect / test / sync / disconnect
//   * the 15-minute scheduled job (secret header)  -> scheduled sync
//   * Loyverse webhooks (secret in the URL)        -> quick sync of new receipts
//
// Every page of receipts is saved by the database function
// ingest_loyverse_receipts() in one transaction, keyed by Loyverse's
// receipt number, so repeating a sync never duplicates sales.
//
// Deploy: Supabase Dashboard -> Edge Functions -> Deploy a new function
// -> Via Editor -> name it  loyverse-sync  -> paste this whole file.
// Then turn OFF "Enforce JWT verification" for this function
// (it checks the signed-in user itself; the scheduler and webhooks don't
// send a user login).
// =====================================================================

import postgres from 'npm:postgres@3.4.5'

const LOYVERSE = 'https://api.loyverse.com/v1.0'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const DB_URL = Deno.env.get('SUPABASE_DB_URL') ?? ''

const PAGE_SIZE = 250
const TIME_BUDGET_MS = 110_000 // stop before Supabase's 150 s limit and resume next time
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hwyl-cron',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const sql = postgres(DB_URL, { prepare: false, max: 3, idle_timeout: 20 })
/** Send any JSON-able value to Postgres as jsonb */
const j = (v: unknown) => sql.json(v as Parameters<typeof sql.json>[0])

// ---------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

class UserError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const manilaMidnightIso = (date: string) => new Date(`${date}T00:00:00+08:00`).toISOString()
const minus = (iso: string, minutes: number) => new Date(Date.parse(iso) - minutes * 60_000).toISOString()

function randomSecret() {
  const b = new Uint8Array(24)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/** Call the Loyverse API, retrying politely on rate limits and temporary errors. */
async function loyverse(token: string, path: string, params: Record<string, string | number | undefined> = {}, init: RequestInit = {}) {
  const url = new URL(LOYVERSE + path)
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v))
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
    if (res.status === 401 || res.status === 403) {
      throw new UserError('Loyverse rejected the access token. It may have been deleted or expired. Create a new one in Loyverse Back Office → Settings → Access tokens and connect again.', 401)
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 1500 * 2 ** attempt
      await sleep(Math.min(wait, 15_000))
      continue
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Loyverse ${path} returned ${res.status}: ${text.slice(0, 300)}`)
    }
    return res.status === 204 ? {} : await res.json()
  }
}

/** Fetch every page of a list endpoint. */
async function loyverseAll(token: string, path: string, key: string, params: Record<string, string | number | undefined> = {}) {
  const out: unknown[] = []
  let cursor: string | undefined
  do {
    const page = await loyverse(token, path, { ...params, limit: PAGE_SIZE, cursor })
    out.push(...((page as Record<string, unknown[]>)[key] ?? []))
    cursor = (page as { cursor?: string }).cursor || undefined
  } while (cursor)
  return out
}

async function currentUser(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return null
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: ANON_KEY } })
  if (!res.ok) return null
  const u = await res.json()
  return u?.id ? { id: u.id } : null
}

async function notifyOwners(businessId: string, title: string, body: string, dedupe: string) {
  await sql`
    insert into notification_logs (user_id, business_id, source, severity, title, body, link, dedupe_key)
    select m.user_id, ${businessId}, 'sync_error', 'warning', ${title}, ${body}, '/settings', ${dedupe}
      from business_members m where m.business_id = ${businessId} and m.role in ('owner', 'manager')
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing`
}

// ---------------------------------------------------------------------
// the sync itself
// ---------------------------------------------------------------------
interface SyncOptions { full?: boolean; maxReceiptPages?: number; triggeredBy?: string | null }

export async function runSync(businessId: string, syncType: 'manual' | 'scheduled' | 'webhook', opts: SyncOptions = {}) {
  const [conn] = await sql`
    select c.status, c.sync_cursors, c.history_start_date::text as history_start, k.access_token
      from loyverse_connections c
      join loyverse_credentials k on k.business_id = c.business_id
     where c.business_id = ${businessId}`
  if (!conn || conn.status !== 'connected') throw new UserError('Loyverse is not connected.', 409)

  // Don't run two syncs for the same café at once
  const [lock] = await sql`
    update loyverse_connections set sync_started_at = now()
     where business_id = ${businessId}
       and (sync_started_at is null or sync_started_at < now() - interval '3 minutes')
    returning 1`
  if (!lock) return { skipped: true, reason: 'A sync is already running. Try again in a minute.' }

  const started = Date.now()
  const runStartIso = new Date().toISOString()
  const [log] = await sql`
    insert into loyverse_sync_logs (business_id, sync_type, resource, status, triggered_by)
    values (${businessId}, ${syncType}, 'all', 'running', ${opts.triggeredBy ?? null}) returning id`

  const token: string = conn.access_token
  const cursors: Record<string, string> = opts.full ? {} : { ...(conn.sync_cursors ?? {}) }
  const createdMin = manilaMidnightIso(conn.history_start ?? `${new Date().getFullYear()}-01-01`)
  const counts = { fetched: 0, inserted: 0, updated: 0, receiptPages: 0, catalog: 0 }
  let more = false

  try {
    // 1. reference data (small)
    const stores = await loyverse(token, '/stores')
    counts.catalog += (await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'stores', ${j((stores as { stores: unknown[] }).stores ?? [])}::jsonb) as n`)[0].n
    const pts = await loyverse(token, '/payment_types', { show_deleted: 'true' })
    counts.catalog += (await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'payment_types', ${j((pts as { payment_types: unknown[] }).payment_types ?? [])}::jsonb) as n`)[0].n
    const cats = await loyverseAll(token, '/categories', 'categories', { show_deleted: 'true' })
    counts.catalog += (await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'categories', ${j(cats)}::jsonb) as n`)[0].n
    const items = await loyverseAll(token, '/items', 'items', { show_deleted: 'true', updated_at_min: cursors.items_since ? minus(cursors.items_since, 10) : undefined })
    counts.catalog += (await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'items', ${j(items)}::jsonb) as n`)[0].n
    cursors.items_since = runStartIso

    // 2. receipts (resumable: a big history import continues on the next run)
    const since = cursors.receipts_since ? minus(cursors.receipts_since, 10) : createdMin
    const receiptRunStart = cursors.receipts_run_started ?? runStartIso
    let pageCursor: string | undefined = cursors.receipts_cursor || undefined
    const maxPages = opts.maxReceiptPages ?? 40
    for (;;) {
      const page = await loyverse(token, '/receipts', { limit: PAGE_SIZE, created_at_min: createdMin, updated_at_min: since, cursor: pageCursor }) as { receipts?: unknown[]; cursor?: string }
      const receipts = page.receipts ?? []
      counts.fetched += receipts.length
      if (receipts.length) {
        const [r] = await sql`select ingest_loyverse_receipts(${businessId}::uuid, ${j(receipts)}::jsonb, ${log.id}::uuid) as res`
        counts.inserted += r.res.inserted
        counts.updated += r.res.updated
      }
      counts.receiptPages++
      pageCursor = page.cursor || undefined
      if (!pageCursor) break
      if (counts.receiptPages >= maxPages || Date.now() - started > TIME_BUDGET_MS) { more = true; break }
    }
    if (more) {
      cursors.receipts_cursor = pageCursor!
      cursors.receipts_run_started = receiptRunStart
    } else {
      cursors.receipts_since = receiptRunStart
      delete cursors.receipts_cursor
      delete cursors.receipts_run_started

      // 2b. Safety net: POS devices that were offline upload sales later with
      //     their original (older) times. Re-check the last 48 hours by sale
      //     time; already-saved receipts are simply updated, never duplicated.
      const recentFrom = new Date(Math.max(Date.parse(createdMin), Date.now() - 48 * 3600_000)).toISOString()
      let c2: string | undefined
      do {
        const page = await loyverse(token, '/receipts', { limit: PAGE_SIZE, created_at_min: recentFrom, cursor: c2 }) as { receipts?: unknown[]; cursor?: string }
        const receipts = page.receipts ?? []
        if (receipts.length) {
          const [r] = await sql`select ingest_loyverse_receipts(${businessId}::uuid, ${j(receipts)}::jsonb, ${log.id}::uuid) as res`
          counts.fetched += receipts.length
          counts.inserted += r.res.inserted
          counts.updated += r.res.updated
        }
        c2 = page.cursor || undefined
      } while (c2 && Date.now() - started < TIME_BUDGET_MS)
    }

    // 3. stock levels for items Loyverse tracks, and cash-register shifts
    if (!more && Date.now() - started < TIME_BUDGET_MS) {
      const [{ tracked }] = await sql`select count(*)::int as tracked from products where business_id = ${businessId} and track_stock`
      if (tracked > 0) {
        const inv = await loyverseAll(token, '/inventory', 'inventory_levels')
        await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'inventory', ${j(inv)}::jsonb)`
      }
      const shiftsFrom = cursors.shifts_since && Date.parse(minus(cursors.shifts_since, 2 * 24 * 60)) > Date.parse(createdMin) ? minus(cursors.shifts_since, 2 * 24 * 60) : createdMin
      const shifts = await loyverseAll(token, '/shifts', 'shifts', { created_at_min: shiftsFrom })
      await sql`select ingest_loyverse_catalog(${businessId}::uuid, 'shifts', ${j(shifts)}::jsonb)`
      cursors.shifts_since = runStartIso
    }

    await sql`
      update loyverse_connections
         set sync_cursors = ${j(cursors)}, last_error = null, sync_started_at = null,
             last_successful_sync_at = case when ${more} then last_successful_sync_at else now() end
       where business_id = ${businessId}`
    await sql`
      update loyverse_sync_logs
         set status = ${more ? 'partial' : 'success'}, finished_at = now(), records_fetched = ${counts.fetched},
             records_inserted = ${counts.inserted}, records_updated = ${counts.updated},
             details = ${j({ ...counts, more, seconds: Math.round((Date.now() - started) / 1000) })}
       where id = ${log.id}`
    return { ok: true, more, ...counts }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // keep progress made so far, so the next run continues from here
    await sql`
      update loyverse_connections
         set sync_cursors = ${j(cursors)}, last_error = ${message}, sync_started_at = null,
             status = case when ${err instanceof UserError && (err as UserError).status === 401} then 'error' else status end
       where business_id = ${businessId}`
    await sql`
      update loyverse_sync_logs set status = 'failed', finished_at = now(), error_message = ${message},
             records_fetched = ${counts.fetched}, records_inserted = ${counts.inserted}, records_updated = ${counts.updated}
       where id = ${log.id}`
    await notifyOwners(businessId, 'Loyverse sync failed', message.slice(0, 200), `sync-error:${new Date().toISOString().slice(0, 10)}`)
    throw err
  }
}

// ---------------------------------------------------------------------
// actions from the website
// ---------------------------------------------------------------------
async function connect(businessId: string, token: string, historyStart: string) {
  token = (token ?? '').trim()
  if (token.length < 10) throw new UserError('Please paste the access token from Loyverse.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(historyStart ?? '')) throw new UserError('Please choose the date to import sales from.')
  const merchant = await loyverse(token, '/merchant/') as { business_name?: string; currency?: { code?: string } }

  const webhookSecret = randomSecret()
  await sql.begin(async (tx) => {
    await tx`
      insert into loyverse_credentials (business_id, access_token, webhook_secret)
      values (${businessId}, ${token}, ${webhookSecret})
      on conflict (business_id) do update set access_token = excluded.access_token, webhook_secret = excluded.webhook_secret`
    await tx`
      insert into loyverse_connections (business_id, status, auth_type, merchant_name, connected_at, last_tested_at, last_test_ok,
                                        history_start_date, sync_cursors, last_error, sync_started_at)
      values (${businessId}, 'connected', 'personal_token', ${merchant.business_name ?? null}, now(), now(), true,
              ${historyStart}, '{}'::jsonb, null, null)
      on conflict (business_id) do update set
        status = 'connected', auth_type = 'personal_token', merchant_name = excluded.merchant_name, connected_at = now(),
        last_tested_at = now(), last_test_ok = true, history_start_date = excluded.history_start_date,
        sync_cursors = '{}'::jsonb, last_error = null, sync_started_at = null`
    // remember where this function lives, so the 15-minute job can call it
    await tx`
      insert into app_private_config (key, value) values ('functions_url', ${SUPABASE_URL})
      on conflict (key) do update set value = excluded.value, updated_at = now()`
  })

  // Optional instant updates: ask Loyverse to ping us when receipts change.
  // If Loyverse refuses, the 15-minute sync still keeps everything current.
  let webhook = false
  try {
    const hook = await loyverse(token, '/webhooks', {}, {
      method: 'POST',
      body: JSON.stringify({ url: `${SUPABASE_URL}/functions/v1/loyverse-sync?hook=${webhookSecret}`, type: 'receipts.update', status: 'ENABLED' }),
    }) as { id?: string }
    if (hook?.id) {
      await sql`update loyverse_connections set webhook_id = ${hook.id} where business_id = ${businessId}`
      webhook = true
    }
  } catch { /* optional */ }

  return { ok: true, merchant: merchant.business_name ?? null, currency: merchant.currency?.code ?? null, webhook }
}

async function testConnection(businessId: string) {
  const [k] = await sql`select access_token from loyverse_credentials where business_id = ${businessId}`
  if (!k) throw new UserError('Loyverse is not connected.', 409)
  try {
    const m = await loyverse(k.access_token, '/merchant/') as { business_name?: string }
    await sql`update loyverse_connections set last_tested_at = now(), last_test_ok = true, merchant_name = ${m.business_name ?? null},
              status = 'connected', last_error = null where business_id = ${businessId}`
    return { ok: true, merchant: m.business_name ?? null }
  } catch (err) {
    await sql`update loyverse_connections set last_tested_at = now(), last_test_ok = false,
              last_error = ${err instanceof Error ? err.message : String(err)} where business_id = ${businessId}`
    throw err
  }
}

async function disconnect(businessId: string) {
  const [c] = await sql`
    select c.webhook_id, k.access_token from loyverse_connections c
      left join loyverse_credentials k on k.business_id = c.business_id where c.business_id = ${businessId}`
  if (c?.webhook_id && c?.access_token) {
    try { await loyverse(c.access_token, `/webhooks/${c.webhook_id}`, {}, { method: 'DELETE' }) } catch { /* already gone */ }
  }
  await sql.begin(async (tx) => {
    await tx`delete from loyverse_credentials where business_id = ${businessId}`
    await tx`update loyverse_connections set status = 'disconnected', webhook_id = null, sync_started_at = null where business_id = ${businessId}`
  })
  return { ok: true } // imported sales are kept
}

// ---------------------------------------------------------------------
// entry point
// ---------------------------------------------------------------------
export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const url = new URL(req.url)

    // A. Loyverse webhook: the payload is only a hint; we fetch the real data ourselves.
    const hook = url.searchParams.get('hook')
    if (hook) {
      const [k] = await sql`select business_id from loyverse_credentials where webhook_secret = ${hook}`
      if (!k) return json({ error: 'unknown hook' }, 404)
      const [recent] = await sql`select 1 from loyverse_sync_logs where business_id = ${k.business_id} and started_at > now() - interval '30 seconds'`
      if (!recent) {
        const work = runSync(k.business_id, 'webhook', { maxReceiptPages: 4 }).catch(() => {})
        // reply to Loyverse right away; finish the sync in the background
        const rt = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime
        if (rt) rt.waitUntil(work); else await work
      }
      return json({ ok: true })
    }

    const body = await req.json().catch(() => ({})) as Record<string, string | boolean | number | undefined>

    // B. The 15-minute scheduled job
    if (body.action === 'scheduled') {
      const [cfg] = await sql`select value from app_private_config where key = 'cron_secret'`
      if (!cfg || req.headers.get('x-hwyl-cron') !== cfg.value) return json({ error: 'forbidden' }, 403)
      return json(await runSync(String(body.business_id), 'scheduled'))
    }

    // C. The website: must be a signed-in owner or manager
    const user = await currentUser(req)
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const [member] = await sql`
      select business_id, role from business_members where user_id = ${user.id} order by created_at limit 1`
    if (!member) return json({ error: 'No business found for this account.' }, 403)
    if (member.role === 'staff') return json({ error: 'Only owners and managers can manage the Loyverse connection.' }, 403)
    const businessId: string = member.business_id

    switch (body.action) {
      case 'connect': return json(await connect(businessId, String(body.token ?? ''), String(body.history_start ?? '')))
      case 'test': return json(await testConnection(businessId))
      case 'disconnect': return json(await disconnect(businessId))
      case 'sync': return json(await runSync(businessId, 'manual', { full: body.full === true, triggeredBy: user.id }))
      default: return json({ error: 'Unknown action.' }, 400)
    }
  } catch (err) {
    const status = err instanceof UserError ? err.status : 500
    return json({ error: err instanceof Error ? err.message : String(err) }, status)
  }
}

Deno.serve(handle)
