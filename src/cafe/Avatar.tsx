import { shade } from './iso'
import type { Accessory, Appearance } from './appearance'

/**
 * An original café character, drawn with simple shapes.
 * Local coordinates: feet at (0,0), top of head around y = -68.
 */
export function AvatarFigure({ look, accessory, animated = true, delay = 0, walking = false, facing = 'front', flip = false }: {
  look: Appearance
  accessory: Accessory
  animated?: boolean
  delay?: number
  walking?: boolean
  facing?: 'front' | 'back'
  flip?: boolean
}) {
  const back = facing === 'back'
  const { skin, hair, outfit, hairStyle } = look
  const outfitDark = shade(outfit, -0.25)
  const pants = '#2b2220'
  const anim = (name: string) => (animated ? name : undefined)
  const style = { animationDelay: `${delay}s` }

  return (
    <g>
      <ellipse cx="0" cy="0" rx="14" ry="5" fill="#000" opacity="0.18" />
      <g transform={flip ? 'scale(-1 1)' : undefined}>
      <g className={walking ? 'hwyl-walkbob' : anim('hwyl-bob')} style={walking ? undefined : style}>
        {/* legs + shoes (swing when walking) */}
        <g className={walking ? 'hwyl-leg-a' : undefined} style={{ transformOrigin: '-4px -22px' }}>
          <rect x="-6.5" y="-23" width="5.5" height="21" rx="2" fill={pants} />
          <ellipse cx="-4" cy="-1.5" rx="4.2" ry="2.2" fill="#1a1110" />
        </g>
        <g className={walking ? 'hwyl-leg-b' : undefined} style={{ transformOrigin: '4px -22px' }}>
          <rect x="1" y="-23" width="5.5" height="21" rx="2" fill={pants} />
          <ellipse cx="4" cy="-1.5" rx="4.2" ry="2.2" fill="#1a1110" />
        </g>

        {/* arms (behind torso) */}
        <g className={walking ? 'hwyl-leg-b' : anim('hwyl-sway')} style={{ ...(walking ? {} : style), transformOrigin: '-11px -40px' }}>
          <rect x="-14.5" y="-42" width="5.5" height="19" rx="2.7" fill={outfitDark} />
          <circle cx="-11.8" cy="-22" r="3" fill={skin} />
        </g>
        <g className={walking ? 'hwyl-leg-a' : undefined} style={{ transformOrigin: '11px -40px' }}>
          <rect x="9" y="-42" width="5.5" height="19" rx="2.7" fill={outfitDark} />
          <circle cx="11.8" cy="-22" r="3" fill={skin} />
        </g>

        {/* torso */}
        <rect x="-10.5" y="-45" width="21" height="25" rx="7" fill={outfit} />
        <path d="M -10.5 -38 Q 0 -34 10.5 -38" stroke={shade(outfit, 0.18)} strokeWidth="1" fill="none" opacity="0.6" />

        {!back && accessory === 'apron' && (
          <g>
            <path d="M -8 -36 H 8 V -12 Q 0 -9 -8 -12 Z" fill="#f4e9d6" />
            <rect x="-3.5" y="-30" width="7" height="4" rx="1" fill="#e3d2b4" />
          </g>
        )}
        {!back && accessory === 'tie' && (
          <g>
            <path d="M -4 -45 L 0 -41 L 4 -45 Z" fill="#f4e9d6" />
            <path d="M -1.6 -41 L 1.6 -41 L 2.6 -30 L 0 -27 L -2.6 -30 Z" fill="#7a2e31" />
          </g>
        )}
        {!back && accessory === 'badge' && <rect x="3" y="-40" width="5" height="3.5" rx="0.8" fill="#d9a15b" stroke="#8a5a26" strokeWidth="0.5" />}
        {accessory === 'clipboard' && (
          <g transform="translate(13 -27) rotate(-8)">
            <rect x="-4" y="-6" width="9" height="12" rx="1" fill="#a87a4a" />
            <rect x="-2.6" y="-4" width="6.2" height="8.5" fill="#fbf6ee" />
            <rect x="-1" y="-7" width="3" height="2" rx="0.5" fill="#777" />
          </g>
        )}
        {accessory === 'tablet' && (
          <g transform="translate(-12 -27) rotate(10)">
            <rect x="-5" y="-6.5" width="10" height="13" rx="1.6" fill="#2a1612" />
            <rect x="-3.8" y="-5.2" width="7.6" height="10.4" rx="0.8" fill="#9ed0c8" />
          </g>
        )}

        {/* neck + head */}
        <rect x="-3" y="-48" width="6" height="5" fill={shade(skin, -0.1)} />
        {hairStyle === 'long' && <path d="M -11 -58 Q -12 -40 -8 -36 L 8 -36 Q 12 -40 11 -58 Z" fill={hair} />}
        {hairStyle === 'ponytail' && <path d="M 8 -60 Q 17 -56 14 -42 Q 12 -48 8 -52 Z" fill={hair} />}
        <circle cx="0" cy="-57" r="11" fill={skin} />

        {/* hair on top */}
        {hairStyle === 'short' && <path d="M -11 -57 Q -11 -70 0 -70 Q 11 -70 11 -57 Q 7 -63 0 -63 Q -6 -63 -11 -57 Z" fill={hair} />}
        {hairStyle === 'buzz' && <path d="M -10.6 -59 Q -9 -68.5 0 -68.5 Q 9 -68.5 10.6 -59 Q 6 -64 0 -64 Q -6 -64 -10.6 -59 Z" fill={hair} />}
        {(hairStyle === 'long' || hairStyle === 'ponytail') && (
          <path d="M -11.5 -55 Q -12 -70 0 -70 Q 12 -70 11.5 -55 Q 9 -62 2 -63 Q -3 -60 -11.5 -55 Z" fill={hair} />
        )}
        {hairStyle === 'bun' && (
          <g fill={hair}>
            <circle cx="0" cy="-71" r="5" />
            <path d="M -11 -56 Q -11 -69 0 -69 Q 11 -69 11 -56 Q 6 -63 0 -62.5 Q -6 -63 -11 -56 Z" />
          </g>
        )}
        {hairStyle === 'curly' && (
          <g fill={hair}>
            {[[-9, -61], [-5, -66], [0, -68], [5, -66], [9, -61], [-10.5, -56], [10.5, -56]].map(([cx, cy]) => (
              <circle key={`${cx}${cy}`} cx={cx} cy={cy} r="4.4" />
            ))}
          </g>
        )}

        {back && (
          <g fill={hair}>
            {hairStyle === 'buzz'
              ? <circle cx="0" cy="-57.5" r="10.6" opacity="0.9" />
              : <circle cx="0" cy="-57.5" r="11.4" />}
            {(hairStyle === 'long') && <path d="M -11.4 -57 L -10 -38 L 10 -38 L 11.4 -57 Z" />}
            {hairStyle === 'ponytail' && <path d="M -2.5 -52 Q 0 -38 2.5 -52 Z" />}
          </g>
        )}

        {/* face */}
        {!back && (<>
        <g className={anim('hwyl-blink')} style={style}>
          <ellipse cx="-3.8" cy="-56" rx="1.35" ry="1.7" fill="#2a1612" />
          <ellipse cx="3.8" cy="-56" rx="1.35" ry="1.7" fill="#2a1612" />
        </g>
        <circle cx="-6.5" cy="-52.5" r="1.8" fill="#e0866d" opacity="0.35" />
        <circle cx="6.5" cy="-52.5" r="1.8" fill="#e0866d" opacity="0.35" />
        <path d="M -2.6 -51.5 Q 0 -49.3 2.6 -51.5" stroke="#6b2d20" strokeWidth="1.1" fill="none" strokeLinecap="round" />
        {accessory === 'glasses' && (
          <g stroke="#2a1612" strokeWidth="0.9" fill="#ffffff" fillOpacity="0.15">
            <circle cx="-4" cy="-56" r="3.3" />
            <circle cx="4" cy="-56" r="3.3" />
            <path d="M -0.7 -56 H 0.7" />
          </g>
        )}
        </>)}
      </g>
      </g>
    </g>
  )
}

/** Standalone avatar (for headers, cards and the settings preview). */
export function AvatarBadge({ look, accessory, size = 56, animated = false, className = '' }: {
  look: Appearance
  accessory: Accessory
  size?: number
  animated?: boolean
  className?: string
}) {
  return (
    <svg viewBox="-24 -78 48 84" width={size} height={size * 1.75} className={className} aria-hidden="true">
      <AvatarFigure look={look} accessory={accessory} animated={animated} />
    </svg>
  )
}
