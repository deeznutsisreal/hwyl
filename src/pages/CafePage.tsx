import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ChevronRight, MousePointerClick } from 'lucide-react'
import { CHARACTERS } from '../lib/characters'
import { useBusiness } from '../business/BusinessProvider'
import { manilaDayAndTime } from '../lib/format'
import CafeScene, { type SceneCharacter } from '../cafe/CafeScene'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'
import { useCharacterStatus } from '../cafe/useCharacterStatus'
import { ROUTE_PERM, usePerms } from '../lib/permissions'

const DOT: Record<string, string> = { alert: 'bg-alert', warning: 'bg-amber', info: 'bg-latte', ok: 'bg-sage' }

export default function CafePage() {
  const { business, settings } = useBusiness()
  const navigate = useNavigate()
  const { status } = useCharacterStatus()
  const { can } = usePerms()
  const allowed = (route: string) => can(ROUTE_PERM[route])

  const characters: SceneCharacter[] = useMemo(
    () =>
      CHARACTERS.map((c) => {
        const saved = settings.characters?.[c.key] as (Partial<Appearance> & { name?: string }) | undefined
        return {
          key: c.key,
          name: saved?.name?.trim() || c.defaultName,
          title: c.title,
          station: c.station,
          blurb: allowed(c.route) ? c.blurb : 'Admin only.',
          route: c.route,
          look: resolveAppearance(c.key, saved),
          locked: !allowed(c.route),
          // only show status for areas this login may open (Jun's board status is Admin-only)
          status: allowed(c.route) && (c.key !== 'operations' || can('operations.view')) ? status[c.key] : undefined,
        }
      }),
    [settings.characters, status, can], // eslint-disable-line react-hooks/exhaustive-deps
  )

  // Door sign: open/closed from your configured operating hours
  const { day, hhmm } = manilaDayAndTime()
  const h = settings.operating_hours?.[day]
  const isOpen = !!h && !h.closed && hhmm >= h.open && hhmm < h.close

  const needsAttention = characters.filter((c) => c.status && (c.status.level === 'alert' || c.status.level === 'warning'))

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-3 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-caramel">Virtual Café</p>
          <h1 className="font-display text-2xl text-maroon md:text-3xl">{business.name}</h1>
        </div>
        <p className="hidden items-center gap-2 text-sm text-sepia md:flex">
          <MousePointerClick className="h-4 w-4" /> Hover to meet the team · click a person, room or object to open their dashboard
        </p>
      </div>

      <motion.section
        initial={{ opacity: 0, scale: 0.99 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="overflow-hidden rounded-3xl border border-latte bg-roast shadow-[var(--shadow-pop)]"
      >
        <CafeScene characters={characters} businessName={business.name} isOpen={isOpen} onOpen={(r) => { if (allowed(r)) navigate(r) }} />
      </motion.section>

      {needsAttention.length > 0 && (
        <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <span className="font-bold text-maroon">Needs attention:</span>
          {needsAttention.map((c) => (
            <Link key={c.key} to={c.route} className="flex items-center gap-2 font-bold text-espresso/85 hover:text-maroon">
              <span className={`h-2.5 w-2.5 rounded-full ${DOT[c.status!.level]}`} />
              {c.name}: {c.status!.message}
            </Link>
          ))}
        </div>
      )}

      {/* Mobile / tablet fallback navigation */}
      <section className="lg:hidden">
        <h2 className="mb-2 px-1 font-display text-lg text-maroon">Your team</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {characters.filter((c) => allowed(c.route)).map((c) => (
            <Link key={c.key} to={c.route} className="card flex items-center gap-3 p-3 active:scale-[0.99]">
              <div className="flex h-14 w-12 shrink-0 items-end justify-center overflow-hidden rounded-xl bg-latte/70">
                <AvatarBadge look={c.look} accessory={ROLE_ACCESSORY[c.key]} size={40} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-display text-base text-espresso">{c.name}</span>
                  {c.status && <span className={`h-2 w-2 rounded-full ${DOT[c.status.level]}`} />}
                </div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-sepia">{c.title}</div>
                {c.status && <div className="break-words text-xs text-espresso/70">{c.status.message}</div>}
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-sepia" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
