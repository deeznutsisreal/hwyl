import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { useAuth } from '../auth/AuthProvider'
import type { CharacterKey } from '../lib/characters'
import { FullScreenError, FullScreenLoading } from '../components/States'

export interface Business {
  id: string
  name: string
  logo_url: string | null
  address: string | null
  currency: string
  timezone: string
}

export interface OperatingDay {
  open: string
  close: string
  closed: boolean
}

export interface BusinessSettings {
  business_id: string
  operating_hours: Record<string, OperatingDay>
  characters: Partial<Record<CharacterKey, { name?: string; title?: string; palette?: string }>>
  notification_preferences: Record<string, boolean>
  inventory_units: string[]
  auto_deduct_inventory: boolean
  demo_mode: boolean
}

interface BusinessState {
  business: Business
  settings: BusinessSettings
  role: 'owner' | 'manager' | 'staff' | 'cafe_manager'
  refresh: () => Promise<void>
}

const BusinessContext = createContext<BusinessState | null>(null)

/**
 * Loads the signed-in person's business. On the very first login it calls the
 * database function bootstrap_business(), which creates "HWYL Community Cafe".
 */
export function BusinessProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [state, setState] = useState<Omit<BusinessState, 'refresh'> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) return
    setError(null)
    try {
      const { data: businessId, error: bootErr } = await supabase.rpc('bootstrap_business')
      if (bootErr) throw bootErr

      const [biz, settings, member] = await Promise.all([
        supabase.from('businesses').select('id, name, logo_url, address, currency, timezone').eq('id', businessId).single(),
        supabase.from('business_settings').select('*').eq('business_id', businessId).single(),
        supabase.from('business_members').select('role').eq('business_id', businessId).eq('user_id', user.id).single(),
      ])
      if (biz.error) throw biz.error
      if (settings.error) throw settings.error
      if (member.error) throw member.error

      setState({ business: biz.data as Business, settings: settings.data as BusinessSettings, role: member.data.role })
    } catch (err) {
      const msg = errorMessage(err)
      setError(
        msg.includes('bootstrap_business') || msg.includes('schema cache')
          ? `The database isn't set up yet (${msg}). Run the SQL migration files in Supabase first — see the setup guide.`
          : msg,
      )
    }
  }, [user])

  useEffect(() => {
    load()
  }, [load])

  if (error) return <FullScreenError title="Couldn't open your café" message={error} onRetry={load} />
  if (!state) return <FullScreenLoading label="Opening the café…" />

  return <BusinessContext.Provider value={{ ...state, refresh: load }}>{children}</BusinessContext.Provider>
}

export function useBusiness() {
  const ctx = useContext(BusinessContext)
  if (!ctx) throw new Error('useBusiness must be used inside <BusinessProvider>')
  return ctx
}

export function useCharacterName(key: CharacterKey, fallback: string) {
  const { settings } = useBusiness()
  return settings.characters?.[key]?.name?.trim() || fallback
}
