import { useState, type FormEvent } from 'react'
import { CheckCircle2, RotateCcw, Save } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { CHARACTERS, type CharacterKey } from '../lib/characters'
import { AvatarBadge } from '../cafe/Avatar'
import {
  DEFAULT_APPEARANCE, HAIR_COLORS, HAIR_STYLES, OUTFIT_COLORS, ROLE_ACCESSORY, SKIN_TONES, resolveAppearance, type Appearance,
} from '../cafe/appearance'
import { Spinner } from '../components/States'

type Draft = Record<CharacterKey, Appearance & { name: string }>

function Swatches({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {options.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c}
            onClick={() => onChange(c)}
            className={`h-6 w-6 rounded-full border-2 transition ${value === c ? 'scale-110 border-maroon ring-2 ring-amber/60' : 'border-white shadow'}`}
            style={{ background: c }}
          />
        ))}
      </div>
    </div>
  )
}

const STYLE_LABELS: Record<string, string> = { short: 'Short', bun: 'Bun', long: 'Long', curly: 'Curly', buzz: 'Buzz cut', ponytail: 'Ponytail' }

/** Rename the café team and change how each person looks, with a live preview. */
export default function CharacterEditor() {
  const { business, settings, refresh, role } = useBusiness()
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(
      CHARACTERS.map((c) => {
        const saved = settings.characters?.[c.key] as (Partial<Appearance> & { name?: string }) | undefined
        return [c.key, { ...resolveAppearance(c.key, saved), name: saved?.name ?? c.defaultName }]
      }),
    ) as Draft,
  )
  const [selected, setSelected] = useState<CharacterKey>('sales')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canEdit = role !== 'staff'

  const current = draft[selected]
  const def = CHARACTERS.find((c) => c.key === selected)!
  const set = (patch: Partial<Appearance & { name: string }>) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [selected]: { ...d[selected], ...patch } }))
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setSaved(false); setError(null)
    try {
      const next: Record<string, unknown> = { ...settings.characters }
      for (const c of CHARACTERS) {
        const d = draft[c.key]
        next[c.key] = {
          ...(settings.characters?.[c.key] ?? {}),
          title: c.title,
          name: d.name.trim() || c.defaultName,
          skin: d.skin, hair: d.hair, hairStyle: d.hairStyle, outfit: d.outfit,
        }
      }
      const { error } = await supabase.from('business_settings').update({ characters: next }).eq('business_id', business.id)
      if (error) throw error
      await refresh()
      setSaved(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-5 md:p-6">
      <h2 className="font-display text-xl text-maroon">Your café team</h2>
      <p className="mt-1 text-sm text-sepia">Rename each character and change how they look. Their signature accessory stays so you can tell roles apart.</p>

      <form onSubmit={submit} className="mt-4">
        {/* character picker */}
        <div className="flex gap-2 overflow-x-auto pb-2">
          {CHARACTERS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setSelected(c.key)}
              className={`flex shrink-0 flex-col items-center rounded-2xl border px-3 pb-2 pt-1 transition ${selected === c.key ? 'border-maroon bg-latte/60' : 'border-latte bg-white hover:bg-cream'}`}
            >
              <AvatarBadge look={draft[c.key]} accessory={ROLE_ACCESSORY[c.key]} size={34} />
              <span className="text-xs font-bold">{draft[c.key].name || c.defaultName}</span>
              <span className="text-[10px] text-sepia">{c.title}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-5 md:grid-cols-[160px_1fr]">
          <div className="flex items-end justify-center rounded-2xl bg-gradient-to-b from-cream to-latte p-3">
            <AvatarBadge look={current} accessory={ROLE_ACCESSORY[selected]} size={84} animated />
          </div>
          <div className="space-y-4">
            <div>
              <label className="label" htmlFor="char-name">{def.title}'s name</label>
              <input id="char-name" className="input" maxLength={24} value={current.name} onChange={(e) => set({ name: e.target.value })} disabled={!canEdit} />
            </div>
            <Swatches label="Skin tone" options={SKIN_TONES} value={current.skin} onChange={(skin) => set({ skin })} />
            <Swatches label="Hair colour" options={HAIR_COLORS} value={current.hair} onChange={(hair) => set({ hair })} />
            <div>
              <div className="label">Hairstyle</div>
              <div className="flex flex-wrap gap-1.5">
                {HAIR_STYLES.map((h) => (
                  <button key={h} type="button" onClick={() => set({ hairStyle: h })}
                    className={`rounded-full border px-3 py-1 text-xs font-bold ${current.hairStyle === h ? 'border-maroon bg-maroon text-cream' : 'border-latte bg-white text-roast hover:bg-cream'}`}>
                    {STYLE_LABELS[h]}
                  </button>
                ))}
              </div>
            </div>
            <Swatches label="Outfit" options={OUTFIT_COLORS} value={current.outfit} onChange={(outfit) => set({ outfit })} />
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => set({ ...DEFAULT_APPEARANCE[selected], name: def.defaultName })}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset {def.title.toLowerCase()} to default
            </button>
          </div>
        </div>

        {canEdit && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-latte pt-4">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <Spinner className="!h-4 !w-4" /> : <Save className="h-4 w-4" />} Save team
            </button>
            {saved && <span className="flex items-center gap-1 text-sm font-bold text-leaf"><CheckCircle2 className="h-4 w-4" /> Saved — visit the café to see them</span>}
            {error && <span className="text-sm text-alert">{error}</span>}
          </div>
        )}
      </form>
    </section>
  )
}
