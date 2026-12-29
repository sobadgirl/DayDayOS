import { useId, type CSSProperties, type MouseEventHandler } from 'react'
import './bot-avatar.css'

export type BotAvatarState = 'idle' | 'running' | 'error' | 'blocked'

export type BotAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | number

export type BotAvatarSubject = {
  id?: string
  name?: string
  accent?: string
  emoji?: string
  online?: boolean
}

export type BotAvatarProps = {
  bot: BotAvatarSubject
  size?: BotAvatarSize
  state?: BotAvatarState
  showOnline?: boolean
  className?: string
  title?: string
  'aria-label'?: string
  onMouseEnter?: MouseEventHandler<HTMLSpanElement>
  onMouseLeave?: MouseEventHandler<HTMLSpanElement>
}

export type BotAvatarTraits = {
  seed: string
  accent: string
  backDx: number
  backDy: number
  backRotate: number
  backScale: number
  backOpacity: number
  bodyTilt: number
  bodyScaleX: number
  eyeVariant: 0 | 1 | 2 | 3 | 4 | 5
  eyeShiftY: number
  sparkle: boolean
  breatheDuration: number
  breatheDelay: number
  blinkDuration: number
  blinkDelay: number
  runDuration: number
  runDelay: number
}

export const BOT_AVATAR_PALETTE = [
  'oklch(62% .16 42)',   // terracotta
  'oklch(55% .12 195)',  // teal
  'oklch(54% .14 265)',  // indigo
  'oklch(56% .13 150)',  // emerald
  'oklch(57% .15 12)',   // rose
  'oklch(60% .15 78)',   // amber
  'oklch(55% .15 300)',  // violet
  'oklch(56% .12 225)',  // cyan-blue
  'oklch(61% .16 26)',   // coral
  'oklch(53% .13 245)',  // cobalt
  'oklch(56% .11 168)',  // sage
  'oklch(54% .14 335)',  // plum
] as const

const BACK_OFFSETS: ReadonlyArray<{ dx: number; dy: number; rotate: number }> = [
  { dx: 3.8, dy: -3.8, rotate: 0 },    // 经典右上叠影（贴合 BrandMark）
  { dx: 4.2, dy: -2.6, rotate: 5 },    // 右上微倾
  { dx: -3.2, dy: -3.4, rotate: -6 },  // 左上叠影
  { dx: 3.6, dy: 2.6, rotate: 6 },     // 右下叠影
  { dx: 4.4, dy: -3.4, rotate: -4 },   // 右上高挑
  { dx: -2.8, dy: 2.4, rotate: -5 },   // 左下叠影
]

const BODY_TILTS = [-4, -2, 0, 2, 4] as const
const BODY_SCALES_X = [0.95, 0.98, 1, 1.03, 1.06] as const
const EYE_SHIFTS_Y = [-0.7, 0, 0.7] as const

/** FNV-1a 32-bit hash for deterministic trait derivation. */
export function hashBotSeed(seed: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function botAvatarColor(seed: string): string {
  const h = hashBotSeed(seed || 'daydayos')
  return BOT_AVATAR_PALETTE[h % BOT_AVATAR_PALETTE.length]
}

export function botAvatarTraits(seed: string): BotAvatarTraits {
  const key = seed || 'daydayos'
  const h1 = hashBotSeed(key)
  const h2 = hashBotSeed(`${key}:shape`)
  const h3 = hashBotSeed(`${key}:eyes`)
  const h4 = hashBotSeed(`${key}:motion`)
  const offset = BACK_OFFSETS[(h1 >>> 4) % BACK_OFFSETS.length]
  const breatheDuration = 3.4 + ((h4 % 18) * 0.12)
  const blinkDuration = 4.2 + (((h4 >>> 5) % 24) * 0.15)
  const runDuration = 1.05 + (((h4 >>> 10) % 10) * 0.05)
  return {
    seed: key,
    accent: BOT_AVATAR_PALETTE[h1 % BOT_AVATAR_PALETTE.length],
    backDx: offset.dx,
    backDy: offset.dy,
    backRotate: offset.rotate,
    backScale: 0.94 + ((h2 % 5) * 0.03),
    backOpacity: 0.38 + ((h2 >>> 4) % 4) * 0.04,
    bodyTilt: BODY_TILTS[(h2 >>> 8) % BODY_TILTS.length],
    bodyScaleX: BODY_SCALES_X[(h2 >>> 12) % BODY_SCALES_X.length],
    eyeVariant: (h3 % 6) as 0 | 1 | 2 | 3 | 4 | 5,
    eyeShiftY: EYE_SHIFTS_Y[(h3 >>> 4) % EYE_SHIFTS_Y.length],
    sparkle: (h3 >>> 8) % 4 === 0,
    breatheDuration: Number(breatheDuration.toFixed(2)),
    breatheDelay: Number((-(((h4 >>> 14) % 100) / 100) * breatheDuration).toFixed(2)),
    blinkDuration: Number(blinkDuration.toFixed(2)),
    blinkDelay: Number((-(((h4 >>> 21) % 100) / 100) * blinkDuration).toFixed(2)),
    runDuration: Number(runDuration.toFixed(2)),
    runDelay: Number((-(((h1 >>> 16) % 100) / 100) * runDuration).toFixed(2)),
  }
}

const SIZE_MAP: Record<Exclude<BotAvatarSize, number>, number> = {
  xs: 24,
  sm: 30,
  md: 36,
  lg: 52,
  xl: 66,
}

const FRONT_D_PATH =
  'M8.5 10.5 H14 C18.4183 10.5 22 14.0817 22 18.5 C22 22.9183 18.4183 26.5 14 26.5 H8.5 C7.39543 26.5 6.5 25.6046 6.5 24.5 V12.5 C6.5 11.3954 7.39543 10.5 8.5 10.5 Z'

const BACK_D_PATH =
  'M8.5 10.5 H13.5 C17.9183 10.5 21.5 14.0817 21.5 18.5 C21.5 22.9183 17.9183 26.5 13.5 26.5 H8.5 C7.39543 26.5 6.5 25.6046 6.5 24.5 V12.5 C6.5 11.3954 7.39543 10.5 8.5 10.5 Z'

function EyeCutouts({ variant, shiftY, state }: { variant: BotAvatarTraits['eyeVariant']; shiftY: number; state: BotAvatarState }) {
  if (state === 'error' || state === 'blocked') {
    return (
      <g transform={`translate(0 ${shiftY})`}>
        <rect x="9.6" y="13.5" width="2.4" height="9.2" rx="1.2" className="ba-eye-cutout" transform="rotate(-12 10.8 18.1)" />
        <rect x="14.3" y="17.3" width="4.4" height="2.2" rx="1.1" className="ba-eye-cutout" />
      </g>
    )
  }

  switch (variant) {
    case 1:
      // 加粗竖胶囊 + 更大右圆点
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <rect x="9.4" y="12.8" width="2.8" height="11.4" rx="1.4" className="ba-eye-cutout" />
          <circle cx="16.5" cy="18.5" r="2.5" className="ba-eye-cutout" />
        </g>
      )
    case 2:
      // 左竖胶囊 + 右横/短胶囊（眨眼感）
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <rect x="9.7" y="13" width="2.4" height="11" rx="1.2" className="ba-eye-cutout" />
          <rect x="14.2" y="17.2" width="4.4" height="2.4" rx="1.2" className="ba-eye-cutout" />
        </g>
      )
    case 3:
      // 好奇微挑：左竖胶囊 + 右圆点略微上移
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <rect x="9.7" y="13.2" width="2.4" height="10.6" rx="1.2" className="ba-eye-cutout" />
          <circle cx="16.4" cy="17.4" r="2.2" className="ba-eye-cutout" />
        </g>
      )
    case 4:
      // 镜像眨眼：左圆点 + 右竖胶囊
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <circle cx="11" cy="18.5" r="2.2" className="ba-eye-cutout" />
          <rect x="15" y="13.8" width="2.4" height="9.4" rx="1.2" className="ba-eye-cutout" />
        </g>
      )
    case 5:
      // 环眼：左竖胶囊 + 右圆环
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <rect x="9.7" y="13" width="2.4" height="11" rx="1.2" className="ba-eye-cutout" />
          <circle cx="16.4" cy="18.5" r="2.5" className="ba-eye-cutout" />
          <circle cx="16.4" cy="18.5" r="1.05" className="ba-front-d" />
        </g>
      )
    case 0:
    default:
      // 经典 DayDayOS Logo：左竖胶囊 + 右圆点
      return (
        <g transform={`translate(0 ${shiftY})`}>
          <rect x="9.7" y="13" width="2.4" height="11" rx="1.2" className="ba-eye-cutout" />
          <circle cx="16.4" cy="18.5" r="2.2" className="ba-eye-cutout" />
        </g>
      )
  }
}

// One observer for the whole list. React 19 calls the ref cleanup on removal.
let visibility: IntersectionObserver | undefined
function observeAvatar(node: HTMLSpanElement | null) {
  if (!node || typeof IntersectionObserver === 'undefined') return
  visibility ??= new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.toggleAttribute('data-ba-offscreen', !entry.isIntersecting)
  })
  visibility.observe(node)
  return () => visibility?.unobserve(node)
}

export function BotAvatar({
  bot,
  size,
  state = 'idle',
  showOnline,
  className = '',
  title,
  'aria-label': ariaLabel,
  onMouseEnter,
  onMouseLeave,
}: BotAvatarProps) {
  const uid = useId()
  const backMaskId = `${uid}-back`
  const seed = bot.id || bot.name || bot.emoji || 'daydayos'
  const traits = botAvatarTraits(seed)
  const accent = bot.accent || traits.accent
  const online = showOnline ?? Boolean(bot.online)
  const px = typeof size === 'number' ? size : size ? SIZE_MAP[size] : undefined

  const style: CSSProperties = {
    '--ba-accent': accent,
    '--ba-breathe-duration': `${traits.breatheDuration}s`,
    '--ba-breathe-delay': `${traits.breatheDelay}s`,
    '--ba-blink-duration': `${traits.blinkDuration}s`,
    '--ba-blink-delay': `${traits.blinkDelay}s`,
    '--ba-run-duration': `${traits.runDuration}s`,
    '--ba-run-delay': `${traits.runDelay}s`,
    ...(px ? { width: px, height: px } : {}),
  } as CSSProperties

  const classes = [
    'bot-avatar',
    'ba-root',
    `ba-state-${state}`,
    online ? 'is-online' : '',
    className,
  ].filter(Boolean).join(' ')

  const minX = Math.min(6.5, 6.5 + traits.backDx)
  const maxX = Math.max(22, 21.5 + traits.backDx)
  const minY = Math.min(10.5, 10.5 + traits.backDy)
  const maxY = Math.max(26.5, 26.5 + traits.backDy)
  const centerShiftX = 16 - (minX + maxX) / 2
  const centerShiftY = 16 - (minY + maxY) / 2

  // The SVG artwork stays fixed. Only the surrounding HTML layers move, so
  // Chromium can composite them without recalculating SVG geometry every frame.
  const body = `translate(14.25 18.5) rotate(${traits.bodyTilt}) scale(${traits.bodyScaleX} 1) translate(-14.25 -18.5)`
  const viewBox = `${4 - centerShiftX} ${4 - centerShiftY} 24 24`
  const origin = (x: number, y: number) =>
    `${(x + centerShiftX - 4) / 24 * 100}% ${(y + centerShiftY - 4) / 24 * 100}%`

  return (
    <span
      ref={observeAvatar}
      className={classes}
      style={style}
      title={title}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
      data-bot-id={bot.id}
      data-avatar-state={state}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span className="ba-art" aria-hidden="true">
        <span className="ba-back-layer" style={{ transformOrigin: origin(14 + traits.backDx, 18.5 + traits.backDy) }}>
          <svg className="ba-svg" viewBox={viewBox} fill="none">
            <defs>
              <mask id={backMaskId}>
                <rect width="32" height="32" fill="#fff" />
                <g transform={body}>
                  <path d={FRONT_D_PATH} fill="#000" stroke="#000" strokeWidth="1.4" />
                </g>
              </mask>
            </defs>
            <g mask={`url(#${backMaskId})`}>
              <g transform={`translate(${traits.backDx} ${traits.backDy}) translate(14 18.5) rotate(${traits.backRotate}) scale(${traits.backScale}) translate(-14 -18.5)`}>
                <path d={BACK_D_PATH} className="ba-back-d" fillOpacity={traits.backOpacity} />
                {traits.sparkle && <circle cx="22.8" cy="10.2" r="1.4" className="ba-back-d" fillOpacity={traits.backOpacity + 0.15} />}
              </g>
            </g>
          </svg>
        </span>
        <span className="ba-front-layer" style={{ transformOrigin: origin(14.25, 18.5) }}>
          <svg className="ba-svg" viewBox={viewBox} fill="none">
            <path transform={body} d={FRONT_D_PATH} className="ba-front-d" />
          </svg>
          <span className="ba-eyes" style={{ transformOrigin: origin(14.25, 18.5 + traits.eyeShiftY) }}>
            <svg className="ba-svg" viewBox={viewBox} fill="none">
              <g transform={body}>
                <EyeCutouts variant={traits.eyeVariant} shiftY={traits.eyeShiftY} state={state} />
              </g>
            </svg>
          </span>
        </span>
      </span>
    </span>
  )
}
