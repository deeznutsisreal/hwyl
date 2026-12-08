import { Link } from 'react-router-dom'
import { ArrowLeft, Construction, FileText } from 'lucide-react'
import { characterByRoute } from '../lib/characters'
import { useBusiness } from '../business/BusinessProvider'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'

/**
 * Placeholder for a module that will be built in a later phase.
 * It never shows invented figures — only what's coming.
 */
export default function ModulePage({ route, title, plan, phase }: { route: string; title?: string; plan: string[]; phase: number }) {
  const { settings } = useBusiness()
  const character = characterByRoute(route)
  const Icon = character?.icon ?? FileText
  const name = character ? settings.characters?.[character.key]?.name?.trim() || character.defaultName : null

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <Link to="/" className="btn-ghost !px-2">
        <ArrowLeft className="h-4 w-4" /> Back to the café
      </Link>

      <header className="flex items-center gap-4">
        {character ? (
          <div className="flex h-20 w-16 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-cream to-latte shadow-[var(--shadow-card)]">
            <AvatarBadge
              look={resolveAppearance(character.key, settings.characters?.[character.key] as Partial<Appearance> | undefined)}
              accessory={ROLE_ACCESSORY[character.key]}
              size={50}
              animated
            />
          </div>
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-maroon text-cream shadow-[var(--shadow-card)]">
            <Icon className="h-7 w-7" />
          </div>
        )}
        <div>
          {name && <p className="text-xs font-bold uppercase tracking-wide text-sepia">{name} · {character?.title}</p>}
          <h1 className="font-display text-3xl text-espresso">{title ?? character?.title}</h1>
        </div>
      </header>

      <div className="card flex items-start gap-3 p-5">
        <Construction className="mt-0.5 h-5 w-5 shrink-0 text-caramel" />
        <div>
          <p className="font-bold">Built in Phase {phase}</p>
          <p className="text-sm text-sepia">The database tables for this module already exist. The screens arrive in Phase {phase}:</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-espresso/85">
            {plan.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </div>
    </div>
  )
}
