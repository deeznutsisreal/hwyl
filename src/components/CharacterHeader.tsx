import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { AvatarBadge } from '../cafe/Avatar'
import { ROLE_ACCESSORY, resolveAppearance, type Appearance } from '../cafe/appearance'
import type { CharacterKey } from '../lib/characters'

export function useCharacterName(key: CharacterKey, fallback: string) {
  const { settings } = useBusiness()
  const saved = settings.characters?.[key] as (Partial<Appearance> & { name?: string }) | undefined
  return { saved, name: saved?.name?.trim() || fallback }
}

/** "Back to the café" + the character's portrait, role and page title. */
export default function CharacterHeader({ role, fallbackName, roleTitle, title, subtitle, actions }: {
  role: CharacterKey; fallbackName: string; roleTitle: string; title: string; subtitle: ReactNode; actions?: ReactNode
}) {
  const { saved, name } = useCharacterName(role, fallbackName)
  return (
    <>
      <Link to="/" className="btn-ghost !px-2"><ArrowLeft className="h-4 w-4" /> Back to the café</Link>
      <header className="flex flex-wrap items-center gap-4">
        <div className="flex h-20 w-16 items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-cream to-latte shadow-[var(--shadow-card)]">
          <AvatarBadge look={resolveAppearance(role, saved)} accessory={ROLE_ACCESSORY[role]} size={50} animated />
        </div>
        <div className="min-w-[180px] flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-sepia">{name} · {roleTitle}</p>
          <h1 className="font-display text-3xl text-espresso">{title}</h1>
          <p className="text-sm text-sepia">{subtitle}</p>
        </div>
        {actions}
      </header>
    </>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto border-b border-latte px-4 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,#000_85%,transparent)] sm:mx-0 sm:px-0" role="tablist" aria-label="Sections">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`shrink-0 border-b-2 px-4 py-2 text-sm font-bold transition ${value === t.id ? 'border-maroon text-maroon' : 'border-transparent text-sepia hover:text-roast'}`}>
          {t.label}
        </button>
      ))}
    </nav>
  )
}
