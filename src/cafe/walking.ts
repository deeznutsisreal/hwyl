import { useEffect, useRef, useState } from 'react'
import type { CharacterKey } from '../lib/characters'

/**
 * Walkable spots on the café floor (grid units) and the clear straight
 * paths between them. Every edge was checked against the furniture so
 * nobody walks through a table, counter or glass wall.
 */
export const NODES: Record<string, [number, number]> = {
  // kitchen
  K1: [1.5, 1.4], K2: [3.3, 1.4], K3: [1.5, 3.3], K4: [2.8, 3.8], K5: [4.7, 2.0], K6: [4.78, 3.8], K7: [2.35, 3.5],
  // behind the counters (coffee station + cashier)
  C1: [5.6, 1.9], C2: [7.35, 2.35], C3: [9.05, 1.7], C4: [9.75, 2.5], C5: [9.75, 3.4], C6: [4.75, 2.6],
  // manager's office
  F1: [1.55, 6.1], F2: [3.0, 5.9], F3: [1.6, 7.6], F5: [3.6, 7.3], F6: [3.1, 4.3],
  // indoor dining
  D1: [4.6, 4.55], D2: [6.7, 4.5], D3: [9.5, 5.0], D4: [4.6, 7.1], D5: [6.7, 7.1], D6: [9.5, 7.1],
  D7: [6.7, 9.9], D8: [9.5, 8.5], D9: [5.2, 9.9], D10: [9.3, 9.9], D11: [9.0, 4.45],
  // personal corner
  P1: [2.45, 9.35], P2: [1.4, 8.6], P3: [3.1, 9.6], P4: [2.9, 10.6],
  // outdoor terrace (through the door at y 8–9)
  O1: [10.6, 8.5], O2: [10.6, 4.6], O3: [10.6, 1.2], O4: [12.8, 4.6], O5: [12.9, 8.6],
}

const EDGES: [string, string][] = [
  ['K1', 'K2'], ['K1', 'K3'], ['K3', 'K7'], ['K7', 'K4'], ['K4', 'K6'], ['K4', 'F6'], ['K2', 'K5'], ['K5', 'C1'],
  ['K6', 'C6'], ['K6', 'D1'],
  ['C6', 'C1'], ['C1', 'C2'], ['C2', 'C3'], ['C3', 'C4'], ['C4', 'C5'], ['C5', 'D3'],
  ['F6', 'F2'], ['F1', 'F2'], ['F2', 'F5'], ['F1', 'F3'], ['F3', 'F5'], ['F5', 'D4'],
  ['D1', 'D2'], ['D2', 'D11'], ['D11', 'D3'], ['D2', 'D5'], ['D3', 'D6'], ['D4', 'D5'], ['D5', 'D6'], ['D5', 'D7'],
  ['D6', 'D8'], ['D8', 'D10'], ['D10', 'D7'], ['D7', 'D9'], ['D9', 'P3'], ['D8', 'O1'],
  ['P1', 'P2'], ['P1', 'P3'], ['P3', 'P4'], ['P1', 'P4'], ['P2', 'F3'],
  ['O1', 'O2'], ['O2', 'O3'], ['O2', 'O4'], ['O1', 'O5'],
]

const NEIGHBORS: Record<string, string[]> = {}
for (const [a, b] of EDGES) {
  ;(NEIGHBORS[a] ??= []).push(b)
  ;(NEIGHBORS[b] ??= []).push(a)
}

/** Each person's home spot and the parts of the café they wander into. */
export const ROUTINES: Record<CharacterKey, { home: string; allowed: string[]; homeBias: number }> = {
  sales: { home: 'C2', allowed: ['C1', 'C2', 'C3', 'C6'], homeBias: 0.6 },
  operations: { home: 'C3', allowed: ['C1', 'C2', 'C3', 'C4', 'C5', 'D2', 'D3', 'D5', 'D6', 'D7', 'D8', 'D10', 'D11', 'O1', 'O2', 'O3', 'O4', 'O5'], homeBias: 0.35 },
  gm: { home: 'D5', allowed: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'O1', 'O2', 'O3', 'O4', 'O5'], homeBias: 0.35 },
  inventory: { home: 'K7', allowed: ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'C6', 'C1', 'F6', 'F2'], homeBias: 0.45 },
  accountant: { home: 'F1', allowed: ['F1', 'F2', 'F3', 'F5', 'F6', 'D4', 'P2'], homeBias: 0.55 },
  assistant: { home: 'P1', allowed: ['P1', 'P2', 'P3', 'P4', 'F3', 'D9'], homeBias: 0.5 },
}

const SPEED = 1.05 // grid tiles per second

/** Distance (in hops) from every allowed node to home, for the "head back home" bias. */
function hopsToHome(home: string, allowed: Set<string>) {
  const dist: Record<string, number> = { [home]: 0 }
  const queue = [home]
  while (queue.length) {
    const n = queue.shift()!
    for (const m of NEIGHBORS[n] ?? []) {
      if (allowed.has(m) && dist[m] === undefined) {
        dist[m] = dist[n] + 1
        queue.push(m)
      }
    }
  }
  return dist
}

export interface WalkerPose {
  x: number
  y: number
  walking: boolean
  facing: 'front' | 'back'
  flip: boolean // true when heading toward the left of the screen
}

interface WalkerState {
  at: string
  to: string | null
  x: number
  y: number
  waitUntil: number
  facing: 'front' | 'back'
  flip: boolean
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Moves every character around their routine. People listed in `paused`
 * (hovered or selected) stand still until released.
 */
export function useWanderers(keys: CharacterKey[], paused: Set<CharacterKey>) {
  const states = useRef<Record<string, WalkerState>>({})
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const [, setTick] = useState(0)
  const [enabled] = useState(() => !prefersReducedMotion())

  // initialise at home
  for (const k of keys) {
    if (!states.current[k]) {
      const [x, y] = NODES[ROUTINES[k].home]
      states.current[k] = { at: ROUTINES[k].home, to: null, x, y, waitUntil: performance.now() + rand(800, 4000), facing: 'front', flip: false }
    }
  }

  useEffect(() => {
    if (!enabled) return
    const meta = Object.fromEntries(
      keys.map((k) => {
        const allowed = new Set(ROUTINES[k].allowed)
        return [k, { allowed, dist: hopsToHome(ROUTINES[k].home, allowed) }]
      }),
    )
    let raf = 0
    let last = performance.now()
    let lastPaint = 0

    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      for (const k of keys) {
        const s = states.current[k]
        if (pausedRef.current.has(k)) {
          // stand still and look at the player
          s.facing = 'front'
          if (!s.to) s.waitUntil = Math.max(s.waitUntil, now + 1500)
          continue
        }
        if (!s.to) {
          if (now < s.waitUntil) continue
          const { allowed, dist } = meta[k]
          const options = (NEIGHBORS[s.at] ?? []).filter((n) => allowed.has(n))
          if (!options.length) continue
          let next = options[Math.floor(Math.random() * options.length)]
          if (s.at !== ROUTINES[k].home && Math.random() < ROUTINES[k].homeBias) {
            next = options.reduce((best, n) => ((dist[n] ?? 99) < (dist[best] ?? 99) ? n : best), options[0])
          }
          s.to = next
        }
        const [tx, ty] = NODES[s.to!]
        const dx = tx - s.x
        const dy = ty - s.y
        const d = Math.hypot(dx, dy)
        const move = SPEED * dt
        // screen direction: right = (dx - dy), down = (dx + dy)
        s.facing = dx + dy < -0.01 ? 'back' : 'front'
        s.flip = dx - dy < 0
        if (d <= move) {
          s.x = tx
          s.y = ty
          s.at = s.to!
          s.to = null
          const atHome = s.at === ROUTINES[k].home
          s.waitUntil = now + (atHome ? rand(4000, 10000) : rand(1500, 5000))
          s.facing = 'front'
        } else {
          s.x += (dx / d) * move
          s.y += (dy / d) * move
        }
      }
      if (now - lastPaint > 33) {
        lastPaint = now
        setTick((t) => (t + 1) % 1_000_000)
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [enabled, keys.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  const poses: Partial<Record<CharacterKey, WalkerPose>> = {}
  for (const k of keys) {
    const s = states.current[k]
    poses[k] = { x: s.x, y: s.y, walking: !!s.to && !paused.has(k), facing: s.facing, flip: s.flip }
  }
  return { poses, enabled }
}
