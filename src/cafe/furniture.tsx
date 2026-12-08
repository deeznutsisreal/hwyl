/* Reusable café props, all built from isometric boxes. */
import { FloorQuad, Prism, iso, pts, shade } from './iso'

export const WOOD = '#8a5a3b'
export const WOOD_LIGHT = '#b98a5e'
export const STEEL = '#b9bec2'
export const CREAM = '#f3e6d0'
export const MAROON = '#5a1f22'

export function Chair({ x, y, back = 'y', color = WOOD }: { x: number; y: number; back?: 'x' | 'y' | 'x+' | 'y+'; color?: string }) {
  const s = 0.42
  return (
    <g>
      <Prism x={x + s / 2 - 0.04} y={y + s / 2 - 0.04} w={0.08} d={0.08} h={0.5} color="#3b2a22" stroke={false} />
      <Prism x={x} y={y} z={0.5} w={s} d={s} h={0.07} color={color} />
      {back === 'y' && <Prism x={x} y={y} z={0.57} w={s} d={0.07} h={0.55} color={color} />}
      {back === 'x' && <Prism x={x} y={y} z={0.57} w={0.07} d={s} h={0.55} color={color} />}
      {back === 'y+' && <Prism x={x} y={y + s - 0.07} z={0.57} w={s} d={0.07} h={0.55} color={color} />}
      {back === 'x+' && <Prism x={x + s - 0.07} y={y} z={0.57} w={0.07} d={s} h={0.55} color={color} />}
    </g>
  )
}

export function Cup({ x, y, z, steam = false, color = CREAM }: { x: number; y: number; z: number; steam?: boolean; color?: string }) {
  const [sx, sy] = iso(x, y, z)
  return (
    <g>
      <Prism x={x - 0.07} y={y - 0.07} z={z} w={0.14} d={0.14} h={0.16} color={color} stroke={false} />
      {steam && (
        <g opacity="0.8">
          <path className="hwyl-steam" d={`M ${sx - 2} ${sy - 9} q -3 -4 0 -8 q 3 -4 0 -8`} stroke="#fff" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          <path className="hwyl-steam" style={{ animationDelay: '1.2s' }} d={`M ${sx + 2} ${sy - 9} q 3 -4 0 -8 q -3 -4 0 -8`} stroke="#fff" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </g>
      )}
    </g>
  )
}

export function Table({ x, y, size = 0.9, color = WOOD_LIGHT, cups = 0 }: { x: number; y: number; size?: number; color?: string; cups?: number }) {
  const c = size / 2
  return (
    <g>
      <Prism x={x + c - 0.25} y={y + c - 0.25} w={0.5} d={0.5} h={0.05} color="#3b2a22" stroke={false} />
      <Prism x={x + c - 0.06} y={y + c - 0.06} w={0.12} d={0.12} h={0.92} color="#3b2a22" stroke={false} />
      <Prism x={x} y={y} z={0.92} w={size} d={size} h={0.07} color={color} />
      {cups >= 1 && <Cup x={x + 0.3} y={y + 0.35} z={0.99} steam />}
      {cups >= 2 && <Cup x={x + 0.62} y={y + 0.6} z={0.99} color="#d9a15b" />}
    </g>
  )
}

export function Plant({ x, y, scale = 1, pot = '#b5653c' }: { x: number; y: number; scale?: number; pot?: string }) {
  const p = 0.38 * scale
  const [cx, cy] = iso(x + p / 2, y + p / 2, 0.42 * scale)
  const r = 13 * scale
  return (
    <g>
      <Prism x={x} y={y} w={p} d={p} h={0.42 * scale} color={pot} />
      <g className="hwyl-leaf">
        <circle cx={cx - r * 0.55} cy={cy - r * 0.7} r={r * 0.75} fill="#4f6b3a" />
        <circle cx={cx + r * 0.55} cy={cy - r * 0.8} r={r * 0.7} fill="#5d7c43" />
        <circle cx={cx} cy={cy - r * 1.4} r={r * 0.85} fill="#6b8b4c" />
        <circle cx={cx - r * 0.2} cy={cy - r * 0.35} r={r * 0.55} fill="#7d9a5a" />
      </g>
    </g>
  )
}

export function PendantLamp({ x, y, night }: { x: number; y: number; night: boolean }) {
  const [tx, ty] = iso(x, y, 3.25)
  const [sx, sy] = iso(x, y, 2.45)
  return (
    <g>
      <line x1={tx} y1={ty} x2={sx} y2={sy - 10} stroke="#2a1612" strokeWidth="1" />
      {night && <ellipse cx={sx} cy={sy + 4} rx="34" ry="22" fill="#ffd28a" opacity="0.25" />}
      <path d={`M ${sx - 4} ${sy - 10} L ${sx + 4} ${sy - 10} L ${sx + 10} ${sy} L ${sx - 10} ${sy} Z`} fill={MAROON} />
      <ellipse cx={sx} cy={sy} rx="10" ry="2.5" fill={night ? '#ffe2a8' : '#f6d9a5'} />
    </g>
  )
}

export function Umbrella({ x, y, colors = [MAROON, CREAM] }: { x: number; y: number; colors?: [string, string] | string[] }) {
  const top = iso(x, y, 2.75)
  const r = 1.0
  const ring: [number, number][] = [iso(x - r, y, 2.25), iso(x, y - r, 2.25), iso(x + r, y, 2.25), iso(x, y + r, 2.25)]
  return (
    <g>
      <Prism x={x - 0.04} y={y - 0.04} w={0.08} d={0.08} h={2.3} color="#d8cbb6" stroke={false} />
      {ring.map((p, i) => {
        const q = ring[(i + 1) % 4]
        return <polygon key={i} points={pts([top, p, q])} fill={shade(colors[i % 2], i === 0 || i === 3 ? 0 : -0.15)} stroke={shade(colors[0], -0.4)} strokeWidth="0.6" />
      })}
    </g>
  )
}

/** Simple wall-mounted window, on the back wall (axis 'x') or left wall (axis 'y'). */
export function Window({ axis, from, to, z0, z1, sky }: { axis: 'x' | 'y'; from: number; to: number; z0: number; z1: number; sky: string }) {
  const P = (u: number, z: number) => (axis === 'x' ? iso(u, 0.01, z) : iso(0.01, u, z))
  const mid = (from + to) / 2
  const zm = (z0 + z1) / 2
  return (
    <g>
      <polygon points={pts([P(from - 0.08, z0 - 0.08), P(to + 0.08, z0 - 0.08), P(to + 0.08, z1 + 0.08), P(from - 0.08, z1 + 0.08)])} fill="#4a2a1f" />
      <polygon points={pts([P(from, z0), P(to, z0), P(to, z1), P(from, z1)])} fill={sky} />
      <polygon points={pts([P(from, z1 - (z1 - z0) * 0.35), P(from + (to - from) * 0.4, z1), P(from + (to - from) * 0.55, z1), P(from, z1 - (z1 - z0) * 0.15)])} fill="#fff" opacity="0.18" />
      <line x1={P(mid, z0)[0]} y1={P(mid, z0)[1]} x2={P(mid, z1)[0]} y2={P(mid, z1)[1]} stroke="#4a2a1f" strokeWidth="2.5" />
      <line x1={P(from, zm)[0]} y1={P(from, zm)[1]} x2={P(to, zm)[0]} y2={P(to, zm)[1]} stroke="#4a2a1f" strokeWidth="2.5" />
    </g>
  )
}

/** Wooden plank lines over a floor area. */
export function Planks({ x, y, w, d, color, along = 'x', gap = 0.5 }: { x: number; y: number; w: number; d: number; color: string; along?: 'x' | 'y'; gap?: number }) {
  const lines = []
  if (along === 'x') {
    for (let v = y + gap; v < y + d - 0.01; v += gap) {
      const [a, b] = iso(x, v), [c, e] = iso(x + w, v)
      lines.push(<line key={v} x1={a} y1={b} x2={c} y2={e} stroke={color} strokeWidth="0.8" opacity="0.5" />)
    }
  } else {
    for (let u = x + gap; u < x + w - 0.01; u += gap) {
      const [a, b] = iso(u, y), [c, e] = iso(u, y + d)
      lines.push(<line key={u} x1={a} y1={b} x2={c} y2={e} stroke={color} strokeWidth="0.8" opacity="0.5" />)
    }
  }
  return <g>{lines}</g>
}

export function CheckerFloor({ x, y, w, d, a, b, size = 0.5 }: { x: number; y: number; w: number; d: number; a: string; b: string; size?: number }) {
  const tiles = []
  for (let i = 0; i < w / size; i++)
    for (let j = 0; j < d / size; j++)
      tiles.push(<FloorQuad key={`${i}-${j}`} x={x + i * size} y={y + j * size} w={size} d={size} fill={(i + j) % 2 ? a : b} />)
  return <g>{tiles}</g>
}
