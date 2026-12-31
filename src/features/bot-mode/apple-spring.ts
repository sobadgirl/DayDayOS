/**
 * Apple Fluid Interfaces spring & rubber-band primitives.
 *
 * Implements:
 * 1. UIScrollView's exact rubber-band curve (WWDC 2018 "Designing Fluid Interfaces"):
 *      f(x, d, c) = (x * d * c) / (d + c * |x|),  c = 0.55
 * 2. Analytical damped harmonic oscillator parameterized by Apple's
 *    (response, dampingFraction) pair (matching SwiftUI `.spring` / CASpringAnimation):
 *      omega_n = 2π / response,  k = omega_n^2,  c = 2 * zeta * omega_n
 *    Frame-rate independent with exact velocity handoff & interruption support.
 * 3. Velocity projection from UIScrollView deceleration rate (default 0.998 / ms).
 */

export interface AppleSpringConfig {
  /** Perceived duration in seconds to complete one undamped cycle (e.g. 0.45–0.65). */
  response: number
  /**
   * Damping ratio ζ:
   * - < 1.0 underdamped (overshoots & bounces back; ~0.64–0.74 gives classic Apple card bounce)
   * - 1.0 critically damped (fastest settle without overshoot)
   */
  dampingFraction: number
  /** Stop threshold for displacement (in output units, typically px). */
  epsilon?: number
  /** Stop threshold for velocity (units / sec). */
  velocityEpsilon?: number
}

export interface SpringSample {
  position: number
  velocity: number
  done: boolean
}

export const APPLE_SPRING_PRESETS = {
  /** Expanding the Home composer down into the docked chat view. */
  expand: { response: 0.56, dampingFraction: 0.68 } satisfies AppleSpringConfig,
  /** Collapsing the docked composer back up to Home center with visible cushioned bounce. */
  collapse: { response: 0.64, dampingFraction: 0.64 } satisfies AppleSpringConfig,
  /** Under-threshold pull release snap-back (snappy, tactile rebound). */
  snapBack: { response: 0.44, dampingFraction: 0.54 } satisfies AppleSpringConfig,
  /** Stacked cards fanning out / settling behind the composer. */
  stack: { response: 0.62, dampingFraction: 0.62 } satisfies AppleSpringConfig,
} as const

/**
 * Exact UIScrollView rubber-band resistance curve (constant c = 0.55).
 * Linear slope `c` near 0 keeps gestures responsive; smoothly asymptotes to `dimension`.
 */
export function appleRubberBand(offset: number, dimension: number, coefficient = 0.55): number {
  const abs = Math.abs(offset)
  if (abs === 0 || dimension <= 0) return 0
  const banded = (abs * dimension * coefficient) / (dimension + coefficient * abs)
  return offset < 0 ? -banded : banded
}

/**
 * UIScrollView deceleration projection: where an inertial gesture would settle.
 */
export function appleProject(initialVelocityPxPerSec: number, decelerationRate = 0.998): number {
  if (!Number.isFinite(initialVelocityPxPerSec) || decelerationRate <= 0 || decelerationRate >= 1) return 0
  return (initialVelocityPxPerSec / 1000) * decelerationRate / (1 - decelerationRate)
}

/**
 * Analytical solution for a spring moving from `from` to `to` with initial `velocity`
 * at elapsed time `t` seconds.
 */
export function sampleAppleSpring(
  from: number,
  to: number,
  initialVelocity: number,
  tSec: number,
  config: AppleSpringConfig,
): SpringSample {
  const { response, dampingFraction, epsilon = 0.15, velocityEpsilon = 2.0 } = config
  if (response <= 0 || !Number.isFinite(tSec) || tSec < 0) {
    return { position: to, velocity: 0, done: true }
  }
  const x0 = from - to
  const v0 = Number.isFinite(initialVelocity) ? initialVelocity : 0
  if (Math.abs(x0) <= epsilon && Math.abs(v0) <= velocityEpsilon) {
    return { position: to, velocity: 0, done: true }
  }

  const omegaN = (2 * Math.PI) / response
  const zeta = Math.max(0.05, dampingFraction)

  let x: number
  let v: number

  if (zeta < 1 - 1e-4) {
    const omegaD = omegaN * Math.sqrt(1 - zeta * zeta)
    const exp = Math.exp(-zeta * omegaN * tSec)
    const cos = Math.cos(omegaD * tSec)
    const sin = Math.sin(omegaD * tSec)
    const c1 = x0
    const c2 = (v0 + zeta * omegaN * x0) / omegaD
    x = exp * (c1 * cos + c2 * sin)
    v = exp * (
      (-zeta * omegaN) * (c1 * cos + c2 * sin)
      + (-c1 * omegaD * sin + c2 * omegaD * cos)
    )
  } else if (zeta <= 1 + 1e-4) {
    const exp = Math.exp(-omegaN * tSec)
    const c2 = v0 + omegaN * x0
    x = exp * (x0 + c2 * tSec)
    v = exp * (c2 - omegaN * (x0 + c2 * tSec))
  } else {
    const root = Math.sqrt(zeta * zeta - 1)
    const r1 = -omegaN * (zeta - root)
    const r2 = -omegaN * (zeta + root)
    const c2 = (v0 - r1 * x0) / (r2 - r1)
    const c1 = x0 - c2
    const e1 = Math.exp(r1 * tSec)
    const e2 = Math.exp(r2 * tSec)
    x = c1 * e1 + c2 * e2
    v = c1 * r1 * e1 + c2 * r2 * e2
  }

  const position = to + x
  const done = tSec > 0.016 && Math.abs(x) <= epsilon && Math.abs(v) <= velocityEpsilon
  return done ? { position: to, velocity: 0, done: true } : { position, velocity: v, done: false }
}

/**
 * Convenience helper to drive a spring over `requestAnimationFrame` with exact
 * time integration and clean cancellation. Returns a cancel function.
 */
export function runAppleSpring(params: {
  from: number
  to?: number
  velocity?: number
  config: AppleSpringConfig
  onFrame: (position: number, velocity: number, progress: number) => void
  onComplete?: () => void
}): () => void {
  const { from, to = 0, velocity = 0, config, onFrame, onComplete } = params
  const span = to - from
  let rafId = 0
  let cancelled = false
  let startTime: number | null = null

  const step = (now: number) => {
    if (cancelled) return
    if (startTime === null) startTime = now
    // Clamp max elapsed jump only if tab slept on frame 0
    const tSec = Math.max(0, (now - startTime) / 1000)
    const sample = sampleAppleSpring(from, to, velocity, tSec, config)
    const progress = Math.abs(span) > 0.001 ? (sample.position - from) / span : 1
    onFrame(sample.position, sample.velocity, progress)
    if (sample.done) {
      cancelled = true
      onComplete?.()
      return
    }
    rafId = window.requestAnimationFrame(step)
  }

  rafId = window.requestAnimationFrame(step)
  return () => {
    cancelled = true
    window.cancelAnimationFrame(rafId)
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}
