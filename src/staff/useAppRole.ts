import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export type AppRole = 'member' | 'staff' | 'new'

/**
 * Which app this login gets: owners/managers ('member') and first-time owners ('new')
 * get the café; linked staff get only their attendance page.
 * If the 0016 database update hasn't been run yet, everyone keeps the café as before.
 */
export function useAppRole(userId: string | undefined): AppRole | null {
  const [role, setRole] = useState<{ user: string; role: AppRole } | null>(null)
  useEffect(() => {
    if (!userId) return
    let live = true
    supabase.rpc('my_app_role').then(({ data, error }) => {
      if (!live) return
      setRole({ user: userId, role: !error && (data === 'staff' || data === 'member' || data === 'new') ? data : 'member' })
    })
    return () => { live = false }
  }, [userId])
  return role && role.user === userId ? role.role : null
}
