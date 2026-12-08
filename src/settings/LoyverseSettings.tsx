import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, KeyRound, PlugZap, RefreshCw, Unplug, Zap } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { callLoyverse, syncUntilDone } from '../lib/loyverse'
import { useDataChanged } from '../lib/events'
import { ConfirmDialog } from '../components/Modal'
import { LoadingState, Spinner } from '../components/States'

interface Conn {
  status: 'not_connected' | 'connected' | 'error' | 'disconnected'
  merchant_name: string | null
  connected_at: string | null
  last_tested_at: string | null
  last_test_ok: boolean | null
  last_successful_sync_at: string | null
  history_start_date: string | null
  last_error: string | null
  scheduled_sync_enabled: boolean
  webhook_id: string | null
}
interface Log { id: string; sync_type: string; status: string; started_at: string; finished_at: string | null; records_fetched: number; records_inserted: number; records_updated: number; error_message: string | null }

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never')

export default function LoyverseSettings() {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [conn, setConn] = useState<Conn | null>(null)
  const [logs, setLogs] = useState<Log[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirm, setConfirm] = useState<'disconnect' | 'full' | null>(null)

  const load = useCallback(async () => {
    const [c, l] = await Promise.all([
      supabase.from('loyverse_connections').select('status, merchant_name, connected_at, last_tested_at, last_test_ok, last_successful_sync_at, history_start_date, last_error, scheduled_sync_enabled, webhook_id').eq('business_id', business.id).maybeSingle(),
      supabase.from('loyverse_sync_logs').select('id, sync_type, status, started_at, finished_at, records_fetched, records_inserted, records_updated, error_message').eq('business_id', business.id).order('started_at', { ascending: false }).limit(10),
    ])
    if (c.error) { setLoadError(c.error.message.includes('history_start_date') ? 'Run 0012_sales_engine.sql in Supabase first.' : errorMessage(c.error)); return }
    setLoadError(null)
    setConn((c.data as Conn) ?? null)
    setLogs((l.data as Log[]) ?? [])
  }, [business.id])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  async function run(label: string, fn: () => Promise<string>) {
    setBusy(label); setMsg(null)
    try { setMsg({ ok: true, text: await fn() }) } catch (err) { setMsg({ ok: false, text: errorMessage(err) }) } finally { setBusy(null); load() }
  }

  const connect = (e: FormEvent) => {
    e.preventDefault()
    run('connect', async () => {
      const r = await callLoyverse<{ merchant: string | null; webhook: boolean }>('connect', { token, history_start: from })
      setToken('')
      setBusy('sync')
      const t = await syncUntilDone((p) => setMsg({ ok: true, text: `Connected to ${r.merchant ?? 'Loyverse'}. Importing sales… ${p.fetched.toLocaleString()} receipts so far.` }))
      return `Connected to ${r.merchant ?? 'Loyverse'}. Imported ${t.inserted.toLocaleString()} receipts.${r.webhook ? ' Instant updates are on.' : ''}`
    })
  }
  const syncNow = (full = false) => run(full ? 'full' : 'sync', async () => {
    const t = await syncUntilDone((p) => setMsg({ ok: true, text: `Syncing… ${p.fetched.toLocaleString()} receipts checked.` }), full)
    return `Sync finished: ${t.fetched.toLocaleString()} receipts checked, ${t.inserted.toLocaleString()} new.`
  })
  const test = () => run('test', async () => {
    const r = await callLoyverse<{ merchant: string | null }>('test')
    return `Connection OK: ${r.merchant ?? 'Loyverse'} answered.`
  })
  const disconnect = () => run('disconnect', async () => { await callLoyverse('disconnect'); setConfirm(null); return 'Disconnected. Your imported sales are kept.' })
  async function toggleSchedule(on: boolean) {
    const { error } = await supabase.from('loyverse_connections').update({ scheduled_sync_enabled: on }).eq('business_id', business.id)
    if (error) setMsg({ ok: false, text: errorMessage(error) })
    load()
  }

  const connected = conn?.status === 'connected' || conn?.status === 'error'

  return (
    <section className="card p-5 md:p-6">
      <div className="flex items-start gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${conn?.status === 'connected' ? 'bg-sage/20 text-leaf' : conn?.status === 'error' ? 'bg-alert/10 text-alert' : 'bg-latte text-sepia'}`}>
          <PlugZap className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <h2 className="font-display text-xl text-maroon">Loyverse connection</h2>
          <p className="text-sm text-sepia">Bea’s sales figures come only from your real Loyverse receipts. Nothing is invented.</p>
        </div>
        {conn && (
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${conn.status === 'connected' ? 'bg-sage/20 text-leaf' : conn.status === 'error' ? 'bg-alert/15 text-alert' : 'bg-latte text-sepia'}`}>
            {conn.status === 'connected' ? 'Connected' : conn.status === 'error' ? 'Needs attention' : 'Not connected'}
          </span>
        )}
      </div>

      {loadError && <p className="mt-3 rounded-lg bg-alert/10 p-2 text-sm text-alert">{loadError}</p>}
      {!conn && !loadError && <LoadingState />}

      {conn && !connected && canEdit && (
        <form onSubmit={connect} className="mt-4 space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-espresso/80">
            <li>In <a className="font-bold text-maroon underline" href="https://r.loyverse.com/" target="_blank" rel="noreferrer">Loyverse Back Office <ExternalLink className="inline h-3 w-3" /></a>, open <b>Settings → Access tokens</b> and click <b>+ Add access token</b>.</li>
            <li>Name it <b>HWYL</b>, save, and copy the token.</li>
            <li>Paste it below. It goes straight to your Supabase server and is never shown again.</li>
          </ol>
          <div className="grid gap-3 md:grid-cols-[1fr_200px]">
            <div>
              <label className="label" htmlFor="lv-token">Access token</label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-sepia/60" />
                <input id="lv-token" type="password" autoComplete="off" className="input !pl-9" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste your Loyverse access token" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="lv-from">Import sales from</label>
              <input id="lv-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
          </div>
          <button className="btn-primary" disabled={!token.trim() || Boolean(busy)}>{busy ? <Spinner className="!h-4 !w-4" /> : <PlugZap className="h-4 w-4" />} Connect & import</button>
        </form>
      )}

      {conn && connected && (
        <div className="mt-4 space-y-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-bold uppercase text-sepia">Loyverse account</dt><dd>{conn.merchant_name ?? '—'}</dd></div>
            <div><dt className="text-xs font-bold uppercase text-sepia">Sales imported from</dt><dd>{conn.history_start_date ?? '—'}</dd></div>
            <div><dt className="text-xs font-bold uppercase text-sepia">Last successful sync</dt><dd>{when(conn.last_successful_sync_at)}</dd></div>
            <div><dt className="text-xs font-bold uppercase text-sepia">Last connection test</dt><dd>{when(conn.last_tested_at)} {conn.last_test_ok === false && <span className="text-alert">(failed)</span>}</dd></div>
            <div><dt className="text-xs font-bold uppercase text-sepia">Instant updates (webhook)</dt><dd>{conn.webhook_id ? 'On' : 'Off: the 15-minute sync keeps you up to date'}</dd></div>
          </dl>
          {conn.last_error && (
            <p className="flex gap-2 rounded-lg bg-alert/10 p-3 text-sm text-alert"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {conn.last_error}</p>
          )}
          {canEdit && (
            <>
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" onClick={() => syncNow(false)} disabled={Boolean(busy)}>{busy === 'sync' ? <Spinner className="!h-4 !w-4" /> : <RefreshCw className="h-4 w-4" />} Sync now</button>
                <button className="btn-ghost border border-latte" onClick={test} disabled={Boolean(busy)}>{busy === 'test' ? <Spinner className="!h-4 !w-4" /> : <Zap className="h-4 w-4" />} Test connection</button>
                <button className="btn-ghost border border-latte" onClick={() => setConfirm('full')} disabled={Boolean(busy)}>Re-import everything</button>
                <button className="btn-ghost text-alert" onClick={() => setConfirm('disconnect')} disabled={Boolean(busy)}><Unplug className="h-4 w-4" /> Disconnect</button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="accent-maroon" checked={conn.scheduled_sync_enabled} onChange={(e) => toggleSchedule(e.target.checked)} />
                Sync automatically every 15 minutes (runs on the server, even when this site is closed)
              </label>
            </>
          )}
        </div>
      )}

      {msg && <p className={`mt-3 flex items-start gap-2 rounded-lg p-2 text-sm ${msg.ok ? 'bg-sage/15 text-leaf' : 'bg-alert/10 text-alert'}`}>{msg.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}{msg.text}</p>}

      {logs.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-bold text-roast">Recent syncs ({logs.length})</summary>
          <table className="mt-2 w-full text-xs">
            <thead><tr className="text-left uppercase tracking-wide text-sepia"><th className="py-1">Started</th><th>Type</th><th>Result</th><th className="text-right">Checked</th><th className="text-right">New</th><th className="text-right">Updated</th></tr></thead>
            <tbody className="divide-y divide-latte">
              {logs.map((l) => (
                <tr key={l.id} title={l.error_message ?? ''}>
                  <td className="py-1">{when(l.started_at)}</td><td className="capitalize">{l.sync_type}</td>
                  <td className={l.status === 'failed' ? 'font-bold text-alert' : l.status === 'success' ? 'text-leaf' : 'text-sepia'}>
                    {l.status === 'partial' ? 'in progress (continues)' : l.status}{l.error_message ? `: ${l.error_message.slice(0, 60)}` : ''}
                  </td>
                  <td className="text-right">{l.records_fetched}</td><td className="text-right">{l.records_inserted}</td><td className="text-right">{l.records_updated}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <ConfirmDialog open={confirm === 'disconnect'} title="Disconnect Loyverse?" confirmLabel="Disconnect" busy={busy === 'disconnect'} onConfirm={disconnect} onCancel={() => setConfirm(null)}
        message={<p>The access token is deleted from your server and syncing stops. <b>Sales already imported are kept.</b> You can connect again any time.</p>} />
      <ConfirmDialog open={confirm === 'full'} title="Re-import everything?" confirmLabel="Re-import" busy={busy === 'full'} onConfirm={() => { setConfirm(null); syncNow(true) }} onCancel={() => setConfirm(null)}
        message={<p>Fetches every receipt again from {conn?.history_start_date ?? 'your start date'}. Existing sales are updated, never duplicated. A long history can take a few minutes.</p>} />
    </section>
  )
}
