import { FunctionsHttpError, FunctionsFetchError, FunctionsRelayError } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { emitDataChanged } from './events'

export interface SyncResult { ok?: boolean; more?: boolean; fetched?: number; inserted?: number; updated?: number; skipped?: boolean; reason?: string }

/** Ask the server-side loyverse-sync function to do something. The token never comes back to the browser. */
export async function callLoyverse<T = SyncResult>(action: 'connect' | 'test' | 'sync' | 'disconnect', extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('loyverse-sync', { body: { action, ...extra } })
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const res = error.context as Response
      const body = await res.json().catch(() => null)
      if (res.status === 404 && !body?.error) throw new Error(NOT_DEPLOYED)
      throw new Error(body?.error ?? `The sync service returned an error (${res.status}).`)
    }
    if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) throw new Error(NOT_DEPLOYED)
    throw error
  }
  if (action !== 'test') emitDataChanged()
  return data as T
}

export const NOT_DEPLOYED =
  'The “loyverse-sync” server function isn’t reachable. Make sure it is deployed in Supabase (Edge Functions) with the exact name loyverse-sync, and that “Enforce JWT verification” is turned off for it.'

/** Keep syncing while the server says there is more (big history imports run in chunks). */
export async function syncUntilDone(onProgress: (total: { fetched: number; inserted: number; rounds: number }) => void, full = false) {
  const total = { fetched: 0, inserted: 0, rounds: 0 }
  for (let i = 0; i < 40; i++) {
    const r = await callLoyverse('sync', i === 0 && full ? { full: true } : {})
    if (r.skipped) throw new Error(r.reason ?? 'A sync is already running.')
    total.fetched += r.fetched ?? 0
    total.inserted += r.inserted ?? 0
    total.rounds++
    onProgress({ ...total })
    if (!r.more) break
  }
  return total
}
