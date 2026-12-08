/**
 * Tiny isometric drawing kit for the café scene.
 * Grid units: x runs toward the lower-right, y toward the lower-left, z is height.
 */
import type { ReactNode } from 'react'

export const TILE_W = 72 // screen width of one floor tile
export const TILE_H = 36 // screen height of one floor tile
export const Z_UNIT = 38 // screen pixels per 1 unit of height
export const ORIGIN = { x: 470, y: 190 } // screen position of grid point (0,0,0)

export function iso(x: number, y: number, z = 0): [number, number] {
  return [ORIGIN.x + ((x - y) * TILE_W) / 2, ORIGIN.y + ((x + y) * TILE_H) / 2 - z * Z_UNIT]
}

export function pts(points: [number, number][]): string {
  return points.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ')
}

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt))))
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/** Flat floor quad. */
export function FloorQuad({ x, y, w, d, z = 0, fill, stroke, opacity, className }: {
  x: number; y: number; w: number; d: number; z?: number; fill: string; stroke?: string; opacity?: number; className?: string
}) {
  return (
    <polygon
      className={className}
      points={pts([iso(x, y, z), iso(x + w, y, z), iso(x + w, y + d, z), iso(x, y + d, z)])}
      fill={fill}
      stroke={stroke}
      strokeWidth={stroke ? 1 : 0}
      opacity={opacity}
    />
  )
}

/**
 * A solid box. Shows its top, front-left (+y) and front-right (+x) faces.
 * `top` / `left` / `right` override the auto-shaded colours.
 */
export function Prism({ x, y, z = 0, w, d, h, color, top, left, right, stroke = true, opacity }: {
  x: number; y: number; z?: number; w: number; d: number; h: number; color: string
  top?: string; left?: string; right?: string; stroke?: boolean; opacity?: number
}) {
  const s = stroke ? shade(color, -0.45) : undefined
  const sw = stroke ? 0.6 : 0
  return (
    <g opacity={opacity}>
      <polygon points={pts([iso(x, y + d, z + h), iso(x + w, y + d, z + h), iso(x + w, y + d, z), iso(x, y + d, z)])}
        fill={left ?? shade(color, -0.12)} stroke={s} strokeWidth={sw} strokeLinejoin="round" />
      <polygon points={pts([iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x + w, y + d, z), iso(x + w, y, z)])}
        fill={right ?? shade(color, -0.3)} stroke={s} strokeWidth={sw} strokeLinejoin="round" />
      <polygon points={pts([iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x, y + d, z + h)])}
        fill={top ?? shade(color, 0.12)} stroke={s} strokeWidth={sw} strokeLinejoin="round" />
    </g>
  )
}

/** Something drawable with a depth key; larger depth is drawn later (in front). */
export interface SceneItem {
  key: string
  depth: number
  node: ReactNode
}

export function depthOf(x: number, y: number, w = 0, d = 0) {
  return x + w / 2 + y + d / 2
}

export function sortByDepth(items: SceneItem[]): SceneItem[] {
  return [...items].sort((a, b) => a.depth - b.depth)
}
