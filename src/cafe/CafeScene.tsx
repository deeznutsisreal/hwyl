import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, X } from 'lucide-react'
import { FloorQuad, Prism, iso, pts, sortByDepth, type SceneItem } from './iso'
import { AvatarFigure } from './Avatar'
import { ROLE_ACCESSORY, type Appearance } from './appearance'
import {
  CREAM, CheckerFloor, Chair, Cup, MAROON, PendantLamp, Planks, Plant, STEEL, Table, Umbrella, WOOD, Window,
} from './furniture'
import type { CharacterKey } from '../lib/characters'
import type { CharacterStatus } from './useCharacterStatus'
import { NODES, ROUTINES, useWanderers, type WalkerPose } from './walking'

// ------------------------------------------------------------------ setup

const VIEW = { x: 50, y: 28, w: 950, h: 642 }
const WALL_H = 3.2

export interface SceneCharacter {
  key: CharacterKey
  name: string
  title: string
  station: string
  blurb: string
  route: string
  look: Appearance
  status?: CharacterStatus
  locked?: boolean
}

interface Zone {
  id: string
  label: string
  x: number; y: number; w: number; d: number
  lx: number; ly: number; lz?: number // where the room label sits
  character: CharacterKey
  about: string
}

const ZONES: Zone[] = [
  { id: 'kitchen', lx: 2.3, ly: 0, lz: 3.55, label: 'Kitchen', x: 0, y: 0, w: 5, d: 4, character: 'inventory', about: 'Stock, ingredients and supplies live here.' },
  { id: 'coffee', lx: 7.6, ly: 0, lz: 3.55, label: 'Coffee station', x: 5, y: 0, w: 5, d: 2.5, character: 'operations', about: 'Where the drinks — and the daily routines — get made.' },
  { id: 'cashier', lx: 7.6, ly: 4.3, label: 'Cashier counter', x: 5, y: 2.5, w: 5, d: 1.5, character: 'sales', about: 'Every order rings through here.' },
  { id: 'office', lx: 2.9, ly: 7.55, label: "Manager's office", x: 0, y: 4, w: 4, d: 4, character: 'accountant', about: 'Bills, receipts and the books.' },
  { id: 'personal', lx: 3.25, ly: 10.9, label: 'Personal corner', x: 0, y: 8, w: 4, d: 3, character: 'assistant', about: 'Your quiet spot for tasks, goals and habits.' },
  { id: 'indoor', lx: 6.3, ly: 10.55, label: 'Indoor dining', x: 4, y: 4, w: 6, d: 7, character: 'gm', about: 'The heart of the café, and the big picture.' },
  { id: 'outdoor', lx: 12.4, ly: 5.1, label: 'Outdoor dining', x: 10, y: 0, w: 4, d: 11, character: 'gm', about: 'Al fresco tables under the string lights.' },
]

const STATUS_COLORS = { alert: '#c0462f', warning: '#d9a15b', info: '#efe3cc', ok: '#7d9a5a' } as const

type DayPart = 'morning' | 'day' | 'dusk' | 'night'

function useManilaHour() {
  // Preview another time of day with ?hour=21 in the address bar
  const preview = Number(new URLSearchParams(window.location.search).get('hour'))
  const hasPreview = new URLSearchParams(window.location.search).has('hour') && preview >= 0 && preview <= 23
  const read = () => hasPreview ? preview : Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', hour12: false }).format(new Date())) % 24
  const [hour, setHour] = useState(read)
  useEffect(() => {
    const t = setInterval(() => setHour(read()), 60_000)
    return () => clearInterval(t)
  }, [])
  return hour
}

function dayPartOf(h: number): DayPart {
  if (h >= 6 && h < 9) return 'morning'
  if (h >= 9 && h < 17) return 'day'
  if (h >= 17 && h < 19) return 'dusk'
  return 'night'
}

const SKY: Record<DayPart, string> = { morning: '#f6d3a3', day: '#bfe1ee', dusk: '#e9a372', night: '#1e2944' }

// ------------------------------------------------------------------ small helpers

/** Wrap part of the scene so it can be hovered, focused and clicked. */
function Hotspot({ label, onActivate, onHover, children }: {
  label: string
  onActivate: () => void
  onHover?: (on: boolean) => void
  children: ReactNode
}) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onActivate()
    }
  }
  return (
    <g
      className="hwyl-hotspot"
      role="button"
      tabIndex={0}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onActivate() }}
      onKeyDown={onKey}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
    >
      <title>{label}</title>
      {children}
    </g>
  )
}

/** Text painted onto the back wall (plane y = 0). */
function BackWallText({ u, z, children, size = 20, fill = CREAM, weight = 700, family = 'Fraunces, Georgia, serif' }: {
  u: number; z: number; children: ReactNode; size?: number; fill?: string; weight?: number; family?: string
}) {
  const [x, y] = iso(u, 0.02, z)
  return (
    <text transform={`matrix(1 0.5 0 1 ${x} ${y})`} fontSize={size} fill={fill} fontWeight={weight} fontFamily={family}>
      {children}
    </text>
  )
}

function GlassPanel({ axis, at, from, to, h = 2.9 }: { axis: 'x' | 'y'; at: number; from: number; to: number; h?: number }) {
  const P = (u: number, z: number) => (axis === 'x' ? iso(at, u, z) : iso(u, at, z))
  return (
    <g>
      <polygon points={pts([P(from, 0), P(to, 0), P(to, h), P(from, h)])} fill="#dcefF3" opacity="0.2" />
      <polygon points={pts([P(from + (to - from) * 0.15, h * 0.95), P(from + (to - from) * 0.4, h * 0.95), P(from + (to - from) * 0.1, h * 0.35)])} fill="#fff" opacity="0.18" />
      <polyline points={pts([P(from, 0), P(from, h), P(to, h)])} fill="none" stroke="#5c3a28" strokeWidth="1.4" strokeLinejoin="round" opacity="0.85" />
      <line x1={P(from, 0.05)[0]} y1={P(from, 0.05)[1]} x2={P(to, 0.05)[0]} y2={P(to, 0.05)[1]} stroke="#5c3a28" strokeWidth="2.2" />
    </g>
  )
}

// ------------------------------------------------------------------ the scene

export default function CafeScene({ characters, businessName, isOpen, onOpen }: {
  characters: SceneCharacter[]
  businessName: string
  isOpen: boolean
  onOpen: (route: string) => void
}) {
  const hour = useManilaHour()
  const part = dayPartOf(hour)
  const night = part === 'night'
  const sky = SKY[part]

  const [hovered, setHoveredNow] = useState<CharacterKey | null>(null)
  const hideTimer = useRef<number | undefined>(undefined)
  // Small delay before hiding, so the mouse can travel from a character to its panel
  const setHovered = useCallback((k: CharacterKey | null) => {
    window.clearTimeout(hideTimer.current)
    if (k) setHoveredNow(k)
    else hideTimer.current = window.setTimeout(() => setHoveredNow(null), 220)
  }, [])
  const [hoveredZone, setHoveredZone] = useState<string | null>(null)
  const [pinned, setPinned] = useState<{ character: CharacterKey; zone?: Zone } | null>(null)
  const [showLabels, setShowLabels] = useState(true)

  const byKey = useMemo(() => Object.fromEntries(characters.map((c) => [c.key, c])) as Record<CharacterKey, SceneCharacter>, [characters])
  const byKeyRef = useRef(byKey)
  byKeyRef.current = byKey
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const open = useCallback((k: CharacterKey) => {
    const c = byKeyRef.current[k]
    if (c) onOpenRef.current(c.route)
  }, [])
  const hover = useCallback((k: CharacterKey) => (on: boolean) => setHovered(on ? k : null), [setHovered])

  // Walking: whoever is hovered or selected stops and waits
  const keys = useMemo(() => characters.map((c) => c.key), [characters])
  const paused = useMemo(() => new Set<CharacterKey>([hovered, pinned?.character].filter(Boolean) as CharacterKey[]), [hovered, pinned])
  const { poses } = useWanderers(keys, paused)
  const poseOf = (k: CharacterKey): WalkerPose => {
    const [x, y] = NODES[ROUTINES[k].home]
    return poses[k] ?? { x, y, walking: false, facing: 'front', flip: false }
  }

  // ---------------- static layers (floor, walls) ----------------
  const floor = useMemo(() => (
    <g>
      {/* diorama base */}
      <Prism x={0} y={0} z={-0.45} w={14} d={11} h={0.45} color="#3b2a22" left="#4a2f24" right="#2f1d16" />
      {/* kitchen tiles */}
      <CheckerFloor x={0} y={0} w={5} d={4} a="#efe4d2" b="#d9c7aa" />
      {/* coffee + cashier: dark wood */}
      <FloorQuad x={5} y={0} w={5} d={4} fill="#6e4630" />
      <Planks x={5} y={0} w={5} d={4} color="#3e2418" along="y" gap={0.42} />
      {/* office carpet */}
      <FloorQuad x={0} y={4} w={4} d={4} fill="#6f4740" />
      <FloorQuad x={0.25} y={4.25} w={3.5} d={3.5} fill="#7e5149" stroke="#5e3832" />
      {/* personal corner + indoor dining: warm wood */}
      <FloorQuad x={0} y={8} w={4} d={3} fill="#b07c52" />
      <Planks x={0} y={8} w={4} d={3} color="#7a4f31" along="x" gap={0.5} />
      <FloorQuad x={4} y={4} w={6} d={7} fill="#a8754c" />
      <Planks x={4} y={4} w={6} d={7} color="#74492d" along="y" gap={0.5} />
      {/* rug in personal corner */}
      <FloorQuad x={0.7} y={8.6} w={2.6} d={2.0} fill="#7d8a5e" stroke="#5c6843" />
      <FloorQuad x={0.95} y={8.85} w={2.1} d={1.5} fill="none" stroke="#e8d5b5" opacity={0.7} />
      {/* outdoor deck */}
      <FloorQuad x={10} y={0} w={4} d={11} fill="#b9946f" />
      <Planks x={10} y={0} w={4} d={11} color="#866446" along="x" gap={0.4} />
      {/* entrance mat */}
      <FloorQuad x={9.3} y={8.1} w={0.65} d={0.8} fill={MAROON} opacity={0.9} />
    </g>
  ), [])

  const zoneLayer = (
    <g>
      {ZONES.map((z) => (
        <polygon
          key={z.id}
          className="hwyl-zone"
          points={pts([iso(z.x, z.y), iso(z.x + z.w, z.y), iso(z.x + z.w, z.y + z.d), iso(z.x, z.y + z.d)])}
          fill="#fff3d6"
          opacity={hoveredZone === z.id ? 0.22 : 0}
          onMouseEnter={() => setHoveredZone(z.id)}
          onMouseLeave={() => setHoveredZone(null)}
          onClick={(e) => { e.stopPropagation(); setPinned({ character: z.character, zone: z }) }}
        >
          <title>{z.label}</title>
        </polygon>
      ))}
    </g>
  )

  const walls = useMemo(() => (
    <g>
      {/* back wall (along x, at y = 0) */}
      <Prism x={-0.2} y={-0.2} w={10.2} d={0.2} h={WALL_H} color="#efe3cc" left="#efe3cc" right="#cdbb9c" top="#5a1f22" />
      <polygon points={pts([iso(0, 0, 0), iso(10, 0, 0), iso(10, 0, 1.0), iso(0, 0, 1.0)])} fill="#7a4a32" />
      <polyline points={pts([iso(0, 0, 1.0), iso(10, 0, 1.0)])} stroke={MAROON} strokeWidth="3" />
      {/* left wall (along y, at x = 0) */}
      <Prism x={-0.2} y={-0.2} w={0.2} d={11.2} h={WALL_H} color="#e6d6ba" right="#e6d6ba" left="#cdbb9c" top="#5a1f22" />
      <polygon points={pts([iso(0, 0, 0), iso(0, 11, 0), iso(0, 11, 1.0), iso(0, 0, 1.0)])} fill="#6d4130" />
      <polyline points={pts([iso(0, 0, 1.0), iso(0, 11, 1.0)])} stroke={MAROON} strokeWidth="3" />

      {/* windows */}
      <Window axis="x" from={1.15} to={3.15} z0={1.55} z1={2.65} sky={sky} />
      <Window axis="y" from={5.0} to={6.9} z0={1.3} z1={2.6} sky={sky} />
      <Window axis="y" from={9.1} to={10.6} z0={1.3} z1={2.6} sky={sky} />

      {/* menu board */}
      <polygon points={pts([iso(5.55, 0.01, 1.6), iso(7.85, 0.01, 1.6), iso(7.85, 0.01, 2.8), iso(5.55, 0.01, 2.8)])} fill="#2b2420" stroke="#6b4226" strokeWidth="3" />
      <BackWallText u={5.8} z={2.55} size={13} fill="#f6ecdc" family="Nunito, sans-serif" weight={800}>MENU</BackWallText>
      {[2.3, 2.12, 1.94, 1.76].map((zz, i) => (
        <g key={zz} opacity="0.75">
          <polyline points={pts([iso(5.8, 0.01, zz), iso(7.05 - (i % 2) * 0.3, 0.01, zz)])} stroke="#f6ecdc" strokeWidth="1.2" />
          <polyline points={pts([iso(7.3, 0.01, zz), iso(7.65, 0.01, zz)])} stroke="#d9a15b" strokeWidth="1.2" />
        </g>
      ))}

      {/* café sign */}
      <polygon points={pts([iso(3.35, 0.01, 1.75), iso(5.35, 0.01, 1.75), iso(5.35, 0.01, 2.85), iso(3.35, 0.01, 2.85)])} fill={MAROON} stroke="#d9a15b" strokeWidth="1.5" />
      <BackWallText u={3.62} z={2.38} size={21}>HWYL</BackWallText>
      <BackWallText u={3.6} z={2.0} size={6.3} fill="#d9a15b" family="Nunito, sans-serif" weight={800}>COMMUNITY CAFE</BackWallText>
    </g>
  ), [sky])

  // ---------------- furniture and characters, sorted by depth ----------------
  const staticItems = useMemo(() => {
  const items: SceneItem[] = []
  const add = (key: string, depth: number, node: ReactNode) => items.push({ key, depth, node })

  // Kitchen
  add('k-counter', 2.9, (
    <Hotspot label="Kitchen counter — Inventory" onActivate={() => open('inventory')} onHover={hover('inventory')}>
      <Prism x={0.25} y={0.05} w={4.4} d={0.85} h={1.05} color="#aeb4b8" top="#e5e8ea" />
      <ellipse cx={iso(0.85, 0.48, 1.05)[0]} cy={iso(0.85, 0.48, 1.05)[1]} rx="10" ry="5" fill="#2e2e2e" />
      <ellipse cx={iso(1.55, 0.48, 1.05)[0]} cy={iso(1.55, 0.48, 1.05)[1]} rx="10" ry="5" fill="#2e2e2e" />
      <Prism x={1.32} y={0.28} z={1.05} w={0.46} d={0.42} h={0.3} color="#5a5f63" />
      <FloorQuad x={2.8} y={0.2} w={0.9} d={0.5} z={1.051} fill="#9aa3a8" stroke="#7b858a" />
      <Prism x={3.15} y={0.12} z={1.05} w={0.06} d={0.06} h={0.35} color="#9aa3a8" stroke={false} />
    </Hotspot>
  ))
  add('k-fridge', 3.6, (
    <Hotspot label="Fridge — Inventory" onActivate={() => open('inventory')} onHover={hover('inventory')}>
      <Prism x={0.05} y={1.15} w={0.85} d={1.0} h={2.45} color={STEEL} right="#a4aaae" left="#c9ced1" />
      <polyline points={pts([iso(0.9, 1.3, 1.5), iso(0.9, 1.3, 1.95)])} stroke="#5f666a" strokeWidth="2.5" strokeLinecap="round" />
      <polyline points={pts([iso(0.9, 1.15, 1.65), iso(0.9, 2.15, 1.65)])} stroke="#8c9397" strokeWidth="1" />
    </Hotspot>
  ))
  add('k-pantry', 3.9, (
    <Hotspot label="Pantry shelves — Inventory" onActivate={() => open('inventory')} onHover={hover('inventory')}>
      <Prism x={0.05} y={2.45} w={0.5} d={1.35} h={2.2} color={WOOD} />
      {[0.55, 1.15, 1.75].map((zz) => (
        <g key={zz}>
          <polyline points={pts([iso(0.55, 2.45, zz), iso(0.55, 3.8, zz)])} stroke="#4a2f20" strokeWidth="1.5" />
          {[0, 1, 2, 3].map((i) => (
            <Prism key={i} x={0.18} y={2.55 + i * 0.3} z={zz} w={0.24} d={0.2} h={0.32}
              color={['#d9a15b', '#7d9a5a', '#f3e6d0', '#7a2e31'][(i + Math.round(zz * 10)) % 4]} stroke={false} />
          ))}
        </g>
      ))}
    </Hotspot>
  ))
  add('k-island', 5.35, (
    <g>
      <Prism x={2.0} y={1.9} w={2.0} d={0.9} h={1.0} color="#7a5230" top="#dfe3e5" />
      <Prism x={2.25} y={2.1} z={1.0} w={0.6} d={0.45} h={0.05} color="#c49a6c" />
      <Prism x={3.2} y={2.15} z={1.0} w={0.4} d={0.4} h={0.18} color="#f3e6d0" />
    </g>
  ))
  add('k-boxes', 7.6, (
    <Hotspot label="Supply boxes — Inventory" onActivate={() => open('inventory')} onHover={hover('inventory')}>
      <Prism x={3.95} y={2.95} w={0.65} d={0.65} h={0.5} color="#c49a6c" />
      <Prism x={4.05} y={3.05} z={0.5} w={0.48} d={0.48} h={0.38} color="#d2ab7c" />
      <polyline points={pts([iso(4.29, 3.05, 0.88), iso(4.29, 3.53, 0.88)])} stroke="#a77c4c" strokeWidth="1.5" />
    </Hotspot>
  ))

  // Coffee station back counter + espresso machine
  add('c-back', 7.95, (
    <g>
      <Prism x={5.1} y={0.05} w={4.75} d={0.85} h={1.05} color="#5c3a28" top="#ece4d7" />
      <Hotspot label="Espresso machine — Operations" onActivate={() => open('operations')} onHover={hover('operations')}>
        <Prism x={5.85} y={0.12} z={1.05} w={1.25} d={0.62} h={0.8} color="#c4c8cc" left="#d6d9dc" right="#9da3a7" />
        <polygon points={pts([iso(5.95, 0.741, 1.35), iso(7.0, 0.741, 1.35), iso(7.0, 0.741, 1.75), iso(5.95, 0.741, 1.75)])} fill={MAROON} />
        <Prism x={6.15} y={0.6} z={1.15} w={0.18} d={0.22} h={0.12} color="#333" stroke={false} />
        <Prism x={6.65} y={0.6} z={1.15} w={0.18} d={0.22} h={0.12} color="#333" stroke={false} />
        <Cup x={6.25} y={0.74} z={1.05} steam />
        <Cup x={6.75} y={0.74} z={1.05} />
      </Hotspot>
      <Prism x={7.4} y={0.2} z={1.05} w={0.4} d={0.4} h={0.62} color="#2f2f2f" />
      <Prism x={7.45} y={0.25} z={1.67} w={0.3} d={0.3} h={0.32} color="#c9a27a" opacity={0.85} />
      {[0, 1, 2].map((i) => <Prism key={i} x={8.25 + i * 0.45} y={0.2} z={1.05} w={0.32} d={0.32} h={0.45} color={['#7a2e31', '#7a5230', '#d9a15b'][i]} />)}
    </g>
  ))

  // Front cashier counter (explicit depth: everything behind it must draw first)
  add('c-front', 13.4, (
    <g>
      <Prism x={5.0} y={3.0} w={4.5} d={0.8} h={1.15} color="#6b3b2a" left="#7a4532" top="#efe3cc" />
      {[5.5, 6.25, 7.0, 7.75, 8.5, 9.25].map((u) => (
        <polyline key={u} points={pts([iso(u, 3.8, 0.12), iso(u, 3.8, 1.0)])} stroke="#4e2a1d" strokeWidth="1.2" opacity="0.6" />
      ))}
      {/* pastry case */}
      <Prism x={5.3} y={3.08} z={1.15} w={1.3} d={0.62} h={0.45} color="#e9f3f5" opacity={0.45} />
      {[0, 1, 2].map((i) => {
        const [px, py] = iso(5.6 + i * 0.38, 3.4, 1.2)
        return <ellipse key={i} cx={px} cy={py} rx="7" ry="3.5" fill={['#d9a15b', '#b07a45', '#e8c48f'][i]} />
      })}
      <Hotspot label="Cash register — Sales" onActivate={() => open('sales')} onHover={hover('sales')}>
        <Prism x={7.0} y={3.1} z={1.15} w={0.72} d={0.52} h={0.3} color="#2b2220" />
        <polygon points={pts([iso(7.1, 3.25, 1.45), iso(7.62, 3.25, 1.45), iso(7.62, 3.1, 1.85), iso(7.1, 3.1, 1.85)])} fill="#2b2220" />
        <polygon points={pts([iso(7.15, 3.24, 1.5), iso(7.57, 3.24, 1.5), iso(7.57, 3.11, 1.8), iso(7.15, 3.11, 1.8)])} fill="#9ed0c8" />
      </Hotspot>
      <Cup x={8.6} y={3.35} z={1.15} color="#d9a15b" />
    </g>
  ))

  // Office
  add('o-desk', 6.6, (
    <Hotspot label="Office desk — Accountant" onActivate={() => open('accountant')} onHover={hover('accountant')}>
      <Prism x={0.6} y={4.55} w={1.95} d={0.85} h={1.0} color="#4e2f22" top="#6b4430" />
      <Prism x={1.25} y={4.7} z={1.0} w={0.75} d={0.08} h={0.55} color="#222" />
      <polygon points={pts([iso(1.3, 4.79, 1.07), iso(1.95, 4.79, 1.07), iso(1.95, 4.79, 1.5), iso(1.3, 4.79, 1.5)])} fill={night ? '#bfe9e2' : '#9ed0c8'} />
      <Prism x={1.55} y={4.85} z={1.0} w={0.12} d={0.18} h={0.03} color="#222" stroke={false} />
      <Prism x={0.75} y={4.95} z={1.0} w={0.38} d={0.3} h={0.06} color="#fbf6ee" />
      <Prism x={2.15} y={5.0} z={1.0} w={0.3} d={0.25} h={0.12} color="#d9a15b" />
      <Cup x={2.3} y={4.75} z={1.0} steam />
    </Hotspot>
  ))
  add('o-cabinet', 7.3, (
    <g>
      <Prism x={0.05} y={6.65} w={0.6} d={0.7} h={1.4} color="#7f8a8f" />
      {[0.45, 0.9].map((zz) => <polyline key={zz} points={pts([iso(0.65, 6.7, zz), iso(0.65, 7.3, zz)])} stroke="#59636a" strokeWidth="1.2" />)}
    </g>
  ))
  add('o-plant', 4.7, <Plant x={0.12} y={4.15} scale={0.9} />)
  // Glass partition on the office's right side (door gap y 6.9–7.7)
  ;[[4, 5], [5, 6], [6, 6.9], [7.7, 8]].forEach(([a, b]) => add(`o-glass-${a}`, 4 + (a + b) / 2 + 0.2, <GlassPanel axis="x" at={4} from={a} to={b} h={2.4} />))

  // Personal corner
  add('p-shelf', 9.3, (
    <Hotspot label="Bookshelf — Personal Assistant" onActivate={() => open('assistant')} onHover={hover('assistant')}>
      <Prism x={0.05} y={8.15} w={0.45} d={1.4} h={2.2} color={WOOD} />
      {[0.15, 0.85, 1.5].map((zz, row) => (
        <g key={zz}>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const y0 = 8.22 + i * 0.21
            const hgt = 0.42 + ((i + row) % 3) * 0.08
            const color = ['#7a2e31', '#d9a15b', '#4f6b3a', '#2f4a5e', '#b07a45', '#f3e6d0'][(i + row * 2) % 6]
            return <polygon key={i} points={pts([iso(0.5, y0, zz), iso(0.5, y0 + 0.17, zz), iso(0.5, y0 + 0.17, zz + hgt), iso(0.5, y0, zz + hgt)])} fill={color} stroke="#2a1612" strokeWidth="0.4" />
          })}
        </g>
      ))}
    </Hotspot>
  ))
  add('p-lamp', 10.2, (
    <g>
      {night && <ellipse cx={iso(0.75, 9.55, 1.9)[0]} cy={iso(0.75, 9.55, 1.9)[1]} rx="40" ry="28" fill="#ffd28a" opacity="0.3" />}
      <Prism x={0.62} y={9.42} w={0.26} d={0.26} h={0.04} color="#2a1612" stroke={false} />
      <Prism x={0.72} y={9.52} w={0.06} d={0.06} h={1.9} color="#2a1612" stroke={false} />
      <Prism x={0.55} y={9.35} z={1.85} w={0.4} d={0.4} h={0.32} color="#f3e6d0" top={night ? '#ffe7b8' : '#f8eedc'} />
    </g>
  ))
  add('p-chair', 11.4, (
    <Hotspot label="Reading chair — Personal Assistant" onActivate={() => open('assistant')} onHover={hover('assistant')}>
      <Prism x={0.75} y={9.95} w={0.95} d={0.95} h={0.42} color={MAROON} />
      <Prism x={0.75} y={9.95} z={0.42} w={0.25} d={0.95} h={0.68} color="#6a2629" />
      <Prism x={0.75} y={9.95} w={0.95} d={0.2} h={0.72} color="#6a2629" />
      <Prism x={0.75} y={10.7} w={0.95} d={0.2} h={0.72} color="#6a2629" />
      <Prism x={1.05} y={10.25} z={0.42} w={0.4} d={0.38} h={0.12} color="#d9a15b" />
    </Hotspot>
  ))
  add('p-table', 13.6, (
    <g>
      <Prism x={1.9} y={10.45} w={0.48} d={0.42} h={0.55} color={WOOD} />
      <Cup x={2.12} y={10.65} z={0.55} steam />
    </g>
  ))
  add('p-plant', 13.8, <Plant x={3.35} y={10.35} />)

  // Indoor dining
  const tables: [number, number, number][] = [[4.9, 5.4, 2], [7.6, 5.4, 1], [4.9, 8.5, 1], [7.6, 8.5, 2]]
  tables.forEach(([tx, ty, cups], i) => {
    add(`t-chair-a-${i}`, tx + ty - 0.1, <Chair x={tx + 0.24} y={ty - 0.55} back="y" />)
    add(`t-chair-b-${i}`, tx + ty + 0.2, <Chair x={tx - 0.55} y={ty + 0.24} back="x" />)
    add(`t-table-${i}`, tx + ty + 0.95, <Table x={tx} y={ty} cups={cups} />)
    add(`t-chair-c-${i}`, tx + ty + 1.6, <Chair x={tx + 1.05} y={ty + 0.24} back="x+" />)
    add(`t-lamp-${i}`, tx + ty + 1.0, <PendantLamp x={tx + 0.45} y={ty + 0.45} night={night} />)
  })
  add('d-plant-1', 15.0, <Plant x={4.3} y={10.4} scale={1.2} />)
  add('d-plant-2', 20.2, <Plant x={9.5} y={10.45} />)

  // Glass front wall between indoor and outdoor (door gap y 8–9)
  ;[0, 1, 2, 3, 4, 5, 6, 7, 9, 10].forEach((a) => add(`g-${a}`, 10 + a + 0.7, <GlassPanel axis="x" at={10} from={a} to={a + 1} />))
  add('door-sign', 18.75, (
    <g>
      <polyline points={pts([iso(10, 8, 0), iso(10, 8, 2.9)])} stroke="#4a2a1f" strokeWidth="4" />
      <polyline points={pts([iso(10, 9, 0), iso(10, 9, 2.9)])} stroke="#4a2a1f" strokeWidth="4" />
      <polyline points={pts([iso(10, 8, 2.9), iso(10, 9, 2.9)])} stroke="#4a2a1f" strokeWidth="4" />
      <polygon points={pts([iso(10.02, 7.15, 1.45), iso(10.02, 7.85, 1.45), iso(10.02, 7.85, 1.8), iso(10.02, 7.15, 1.8)])} fill={isOpen ? '#4f6b3a' : MAROON} stroke="#f3e6d0" strokeWidth="1" />
      <text transform={`matrix(1 -0.5 0 1 ${iso(10.02, 7.8, 1.55)[0]} ${iso(10.02, 7.8, 1.55)[1]})`} fontSize="9.5" fill="#f3e6d0" fontWeight="800" fontFamily="Nunito, sans-serif">
        {isOpen ? 'OPEN' : 'CLOSED'}
      </text>
    </g>
  ))

  // Outdoor dining
  const outdoor: [number, number][] = [[11.3, 2.2], [11.5, 6.6]]
  outdoor.forEach(([tx, ty], i) => {
    add(`od-chair-a-${i}`, tx + ty - 0.1, <Chair x={tx + 0.24} y={ty - 0.55} back="y" color="#c9a27a" />)
    add(`od-table-${i}`, tx + ty + 0.95, <Table x={tx} y={ty} cups={1} color="#d8c3a0" />)
    add(`od-chair-b-${i}`, tx + ty + 1.6, <Chair x={tx + 1.05} y={ty + 0.24} back="x+" color="#c9a27a" />)
    add(`od-umb-${i}`, tx + ty + 1.7, <Umbrella x={tx + 0.45} y={ty + 0.45} colors={i ? ['#7d8a5e', CREAM] : [MAROON, CREAM]} />)
  })
  add('od-plant-1', 13.9, <Plant x={13.3} y={0.35} scale={1.3} pot="#8a5a3b" />)
  add('od-plant-2', 18.4, <Plant x={13.3} y={4.6} scale={1.1} pot="#8a5a3b" />)
  add('od-plant-3', 23.9, <Plant x={13.25} y={10.3} scale={1.3} pot="#8a5a3b" />)
  add('od-bench', 21.5, <Prism x={11.2} y={9.6} w={1.6} d={0.45} h={0.45} color="#9a6b44" />)

  // Railings + string lights (front-most)
  const rail = (
    <g>
      {Array.from({ length: 12 }, (_, i) => <Prism key={`r${i}`} x={13.92} y={Math.min(i, 10.92)} w={0.08} d={0.08} h={1.0} color="#4a2f24" stroke={false} />)}
      {Array.from({ length: 4 }, (_, i) => <Prism key={`f${i}`} x={10 + i} y={10.92} w={0.08} d={0.08} h={1.0} color="#4a2f24" stroke={false} />)}
      <Prism x={13.9} y={0} z={0.95} w={0.1} d={11} h={0.08} color="#5c3a28" />
      <Prism x={10} y={10.9} z={0.95} w={4} d={0.1} h={0.08} color="#5c3a28" />
    </g>
  )
  add('rail', 30, rail)

  const bulbs = (row: number, n = 8) =>
    Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1)
      const x = 10.05 + t * 3.85
      const z = 2.95 - t * 0.7 - Math.sin(t * Math.PI) * 0.25
      return iso(x, row, z)
    })
  const strings = (
    <g>
      {[0.6, 4.4, 8.3].map((row) => {
        const b = bulbs(row)
        return (
          <g key={row}>
            <polyline points={pts(b)} fill="none" stroke="#2a1612" strokeWidth="0.8" />
            {b.map(([bx, by], i) => (
              <g key={i}>
                {night && <circle cx={bx} cy={by + 2} r="7" fill="#ffd28a" opacity="0.35" />}
                <circle cx={bx} cy={by + 2} r="2.2" fill={night ? '#fff0c2' : '#f3d9a4'} />
              </g>
            ))}
          </g>
        )
      })}
      <Prism x={13.88} y={0.55} w={0.06} d={0.06} h={2.3} color="#4a2f24" stroke={false} />
      <Prism x={13.88} y={4.35} w={0.06} d={0.06} h={2.3} color="#4a2f24" stroke={false} />
      <Prism x={13.88} y={8.25} w={0.06} d={0.06} h={2.3} color="#4a2f24" stroke={false} />
    </g>
  )
  add('strings', 31, strings)

  return items
  }, [night, isOpen, open, hover])

  const items: SceneItem[] = [...staticItems]
  const add = (key: string, depth: number, node: ReactNode) => items.push({ key, depth, node })

  // Characters (positions change as they walk)
  for (const c of characters) {
    const pose = poseOf(c.key)
    const [sx, sy] = iso(pose.x, pose.y)
    const st = c.status
    const attention = st && (st.level === 'alert' || st.level === 'warning')
    const active = hovered === c.key || pinned?.character === c.key
    add(`ch-${c.key}`, pose.x + pose.y + 0.3, (
      <g transform={`translate(${sx} ${sy})`}>
        <Hotspot label={`${c.name}, ${c.title}. Open dashboard.`} onActivate={() => open(c.key)} onHover={hover(c.key)}>
          <rect x="-18" y="-78" width="36" height="86" fill="transparent" />
          {active && <ellipse cx="0" cy="0" rx="20" ry="8" fill="none" stroke="#d9a15b" strokeWidth="2.5" />}
          <AvatarFigure look={c.look} accessory={ROLE_ACCESSORY[c.key]} delay={(NODES[ROUTINES[c.key].home][0] * 0.37) % 2}
            walking={pose.walking} facing={pose.facing} flip={pose.flip} />
          {/* status bubble */}
          {st && st.level !== 'ok' && (
            <g transform="translate(0 -88)">
              {st.level === 'alert' && <circle r="9" fill={STATUS_COLORS.alert} className="hwyl-pulse" />}
              <circle r="8.5" fill={STATUS_COLORS[st.level]} stroke={attention ? '#fff' : '#b9a58a'} strokeWidth="1.5" />
              <text y="3.6" textAnchor="middle" fontSize="10" fontWeight="900" fontFamily="Nunito, sans-serif" fill={attention ? '#fff' : '#7a5230'}>
                {attention ? (st.count && st.count < 100 ? st.count : '!') : '…'}
              </text>
            </g>
          )}
        </Hotspot>
      </g>
    ))
  }

  const sorted = sortByDepth(items)

  // Tint for time of day
  const tint = { morning: { c: '#ffb46b', o: 0.08 }, day: null, dusk: { c: '#e07a3f', o: 0.12 }, night: { c: '#0f1630', o: 0.32 } }[part]

  // ---------------- floating info panel ----------------
  const activeKey = hovered ?? pinned?.character ?? null
  const activeChar = activeKey ? byKey[activeKey] : null
  const panelZone = !hovered ? pinned?.zone : undefined
  let panelPos: { left: number; top: number } | null = null
  if (activeKey) {
    const ap = poseOf(activeKey)
    const [sx, sy] = iso(ap.x, ap.y)
    panelPos = { left: ((sx - VIEW.x) / VIEW.w) * 100, top: ((sy - 100 - VIEW.y) / VIEW.h) * 100 }
  }
  const hz = ZONES.find((z) => z.id === hoveredZone)

  return (
    <div className="relative select-none">
      <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-2">
        <button className="rounded-full bg-espresso/70 px-3 py-1 text-xs font-bold text-cream backdrop-blur hover:bg-espresso/90" onClick={() => setShowLabels((v) => !v)}>
          {showLabels ? 'Hide room labels' : 'Show room labels'}
        </button>
        <span className="rounded-full bg-espresso/50 px-3 py-1 text-xs font-bold text-latte backdrop-blur">
          {{ morning: 'Morning', day: 'Daytime', dusk: 'Golden hour', night: 'Night' }[part]} in Manila
        </span>
      </div>

      <svg
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`Virtual ${businessName}. Click a character to open their dashboard.`}
        onClick={() => setPinned(null)}
      >
        <defs>
          <radialGradient id="hwyl-bg" cx="50%" cy="35%" r="75%">
            <stop offset="0%" stopColor={night ? '#2b2230' : '#f7ead5'} />
            <stop offset="100%" stopColor={night ? '#130d12' : '#e3cdab'} />
          </radialGradient>
        </defs>
        <rect x={VIEW.x} y={VIEW.y} width={VIEW.w} height={VIEW.h} fill="url(#hwyl-bg)" />

        {walls}
        {floor}
        {zoneLayer}
        {sorted.map((it) => <g key={it.key}>{it.node}</g>)}

        {/* name tags on top, so furniture never hides them */}
        {characters.map((c) => {
          const tag = poseOf(c.key)
          const [nx, ny] = iso(tag.x, tag.y)
          return (
            <g key={`tag-${c.key}`} transform={`translate(${nx} ${ny + 15})`} pointerEvents="none">
              <rect x={-(c.name.length * 3.4 + 8)} y="-7" width={c.name.length * 6.8 + 16} height="14" rx="7" fill="#2a1612" opacity="0.78" />
              <text y="3.6" textAnchor="middle" fontSize="10" fontWeight="800" fontFamily="Nunito, sans-serif" fill="#f6ecdc">{c.name}</text>
            </g>
          )
        })}

        {tint && <rect x={VIEW.x} y={VIEW.y} width={VIEW.w} height={VIEW.h} fill={tint.c} opacity={tint.o} pointerEvents="none" style={{ mixBlendMode: 'multiply' }} />}

        {/* room labels */}
        {ZONES.map((z) => {
          const show = showLabels || hoveredZone === z.id
          if (!show) return null
          const [lx, ly] = iso(z.lx, z.ly, z.lz ?? 0)
          const w = z.label.length * 5.8 + 14
          return (
            <g key={z.id} transform={`translate(${lx} ${ly})`} pointerEvents="none" opacity={hoveredZone && hoveredZone !== z.id ? 0.55 : 0.95}>
              <rect x={-w / 2} y="-8" width={w} height="16" rx="8" fill="#fbf6ee" stroke="#b07a45" strokeWidth="1" />
              <text y="3.6" textAnchor="middle" fontSize="9.5" fontWeight="800" fontFamily="Nunito, sans-serif" fill="#5a1f22">{z.label}</text>
            </g>
          )
        })}
      </svg>

      <AnimatePresence>
        {activeChar && panelPos && (
          <div
            key={activeChar.key + (panelZone?.id ?? '')}
            className="pointer-events-none absolute z-20"
            style={{
              left: `${Math.min(Math.max(panelPos.left, 14), 86)}%`,
              top: `${Math.max(panelPos.top, 30)}%`,
              transform: 'translate(-50%, -100%)',
            }}
          >
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-auto relative w-64 rounded-2xl border border-latte bg-foam/95 p-4 shadow-[var(--shadow-pop)] backdrop-blur"
            onMouseEnter={() => activeChar && setHovered(activeChar.key)}
            onMouseLeave={() => setHovered(null)}
          >
            {pinned && !hovered && (
              <button className="absolute right-2 top-2 rounded-lg p-1 text-sepia hover:bg-latte/60" onClick={() => setPinned(null)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            )}
            {panelZone && <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-caramel">{panelZone.label} · {panelZone.about}</p>}
            <p className="font-display text-lg leading-tight text-espresso">{activeChar.name}</p>
            <p className="text-xs font-bold uppercase tracking-wide text-sepia">{activeChar.title} · {activeChar.station}</p>
            <p className="mt-2 text-sm text-espresso/80">{activeChar.blurb}</p>
            {activeChar.status && (
              <p className="mt-2 flex items-center gap-2 text-xs font-bold text-espresso/80">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLORS[activeChar.status.level], boxShadow: '0 0 0 1px rgba(0,0,0,0.15)' }} />
                {activeChar.status.message}
              </p>
            )}
            {activeChar.locked
              ? <p className="mt-3 rounded-lg bg-latte/50 px-2 py-1.5 text-center text-xs font-bold text-sepia">Admin only</p>
              : <button className="btn-primary mt-3 w-full !py-1.5" onClick={() => onOpen(activeChar.route)}>
                  Open dashboard <ArrowRight className="h-4 w-4" />
                </button>}
          </motion.div>
          </div>
        )}
      </AnimatePresence>

      {hz && !activeChar && <span className="sr-only">{hz.label}</span>}
    </div>
  )
}

