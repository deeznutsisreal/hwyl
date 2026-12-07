import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** True when both environment variables are present. */
export const isSupabaseConfigured = Boolean(url && anonKey)

// The anon (publishable) key is designed to be public. Your data is protected
// by Row Level Security in the database, not by hiding this key.
export const supabase = createClient(url ?? 'http://missing-config.invalid', anonKey ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
