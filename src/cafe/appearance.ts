import type { CharacterKey } from '../lib/characters'

export const SKIN_TONES = ['#f6d5b8', '#eabb92', '#d49d6f', '#b67b4e', '#8e5a36', '#5f3b24']
export const HAIR_COLORS = ['#1d1310', '#3b2416', '#6b4226', '#a0662f', '#c7bfb4', '#7a2e31']
export const OUTFIT_COLORS = ['#5a1f22', '#7a5230', '#4f6b3a', '#2f4a5e', '#b07a45', '#8a3b52', '#3a3a3a', '#c98b3c']
export const HAIR_STYLES = ['short', 'bun', 'long', 'curly', 'buzz', 'ponytail'] as const
export type HairStyle = (typeof HAIR_STYLES)[number]

export type Accessory = 'badge' | 'glasses' | 'tie' | 'clipboard' | 'apron' | 'tablet'

export interface Appearance {
  skin: string
  hair: string
  hairStyle: HairStyle
  outfit: string
}

/** Each role keeps a signature accessory so you can tell them apart at a glance. */
export const ROLE_ACCESSORY: Record<CharacterKey, Accessory> = {
  sales: 'badge',
  accountant: 'glasses',
  gm: 'tie',
  inventory: 'clipboard',
  operations: 'apron',
  assistant: 'tablet',
}

export const DEFAULT_APPEARANCE: Record<CharacterKey, Appearance> = {
  sales: { skin: SKIN_TONES[1], hair: HAIR_COLORS[0], hairStyle: 'long', outfit: OUTFIT_COLORS[0] },
  accountant: { skin: SKIN_TONES[2], hair: HAIR_COLORS[1], hairStyle: 'buzz', outfit: OUTFIT_COLORS[3] },
  gm: { skin: SKIN_TONES[3], hair: HAIR_COLORS[4], hairStyle: 'short', outfit: OUTFIT_COLORS[1] },
  inventory: { skin: SKIN_TONES[1], hair: HAIR_COLORS[2], hairStyle: 'bun', outfit: OUTFIT_COLORS[2] },
  operations: { skin: SKIN_TONES[4], hair: HAIR_COLORS[0], hairStyle: 'curly', outfit: OUTFIT_COLORS[4] },
  assistant: { skin: SKIN_TONES[0], hair: HAIR_COLORS[3], hairStyle: 'ponytail', outfit: OUTFIT_COLORS[5] },
}

/** Merge saved settings over the defaults, ignoring anything invalid. */
export function resolveAppearance(key: CharacterKey, saved?: Partial<Appearance> | null): Appearance {
  const d = DEFAULT_APPEARANCE[key]
  const okColor = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
  return {
    skin: okColor(saved?.skin) ? saved!.skin! : d.skin,
    hair: okColor(saved?.hair) ? saved!.hair! : d.hair,
    outfit: okColor(saved?.outfit) ? saved!.outfit! : d.outfit,
    hairStyle: HAIR_STYLES.includes(saved?.hairStyle as HairStyle) ? (saved!.hairStyle as HairStyle) : d.hairStyle,
  }
}
