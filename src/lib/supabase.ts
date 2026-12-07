import { createClient } from '@supabase/supabase-js'

/**
 * Cleans up common copy-paste mistakes in the environment variables:
 * spaces, quotes, a "NAME=" prefix, and anything after ".supabase.co"
 * (like /rest/v1/ or a trailing slash).
 */
function cleanValue(raw: string | undefined): string {
  let v = (raw ?? '').trim()
  const eq = v.indexOf('=')
  if (/^[A-Z_]+=/.test(v) && eq > 0) v = v.slice(eq + 1).trim() // drop "NEXT_PUBLIC_SUPABASE_URL=" etc.
  return v.replace(/^["']|["']$/g, '').trim()
}

function cleanUrl(raw: string | undefined): string {
  const v = cleanValue(raw)
  if (!v) return ''
  try {
    return new URL(v.startsWith('http') ? v : `https://${v}`).origin // keeps only https://xxxx.supabase.co
  } catch {
    return ''
  }
}

const url = cleanUrl(import.meta.env.VITE_SUPABASE_URL as string | undefined)
const anonKey = cleanValue(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)

/** True when both environment variables are present and the URL looks valid. */
export const isSupabaseConfigured = Boolean(url && anonKey)

/** Shown on the sign-in screen so you can check which project the site talks to. Not a secret. */
export const supabaseHost = url ? new URL(url).host : '(missing)'
export const supabaseLooksRight = /\.supabase\.co$/.test(supabaseHost)
export const anonKeyHint = anonKey ? `${anonKey.slice(0, 12)}… (${anonKey.length} characters)` : '(missing)'

// The anon (publishable) key is designed to be public. Your data is protected
// by Row Level Security in the database, not by hiding this key.
export const supabase = createClient(url || 'http://missing-config.invalid', anonKey || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
