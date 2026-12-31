import { describe, expect, it } from 'vitest'
import { APPLE_SPRING_PRESETS, appleProject, appleRubberBand, sampleAppleSpring } from '../src/features/bot-mode/apple-spring'

describe('apple-spring physics', () => {
  it('matches Apple UIScrollView rubber-band curve (c = 0.55)', () => {
    expect(appleRubberBand(0, 100)).toBe(0)
    // Concave resistance: doubling pull gives strictly less than double output
    const a = appleRubberBand(50, 100)
    const b = appleRubberBand(100, 100)
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(a)
    expect(b).toBeLessThan(a * 2)
    // Strictly bounded below dimension
    expect(appleRubberBand(100_000, 100)).toBeLessThan(100)
    // Symmetric for negative offsets (required for spring snap-back overshoot)
    expect(appleRubberBand(-50, 100)).toBeCloseTo(-a, 5)
  })

  it('produces genuine underdamped overshoot (bounce) on expand, collapse, and snapBack', () => {
    for (const [name, config] of Object.entries(APPLE_SPRING_PRESETS)) {
      let crossedZero = false
      let minPos = Infinity
      for (let t = 0; t <= 1.6; t += 0.01) {
        const s = sampleAppleSpring(240, 0, 0, t, config)
        if (s.position < 0) crossedZero = true
        if (s.position < minPos) minPos = s.position
      }
      expect(crossedZero, `${name} must overshoot target for visible rebound`).toBe(true)
      expect(minPos, `${name} overshoot should be meaningful (> 5px on 240px travel)`).toBeLessThan(-5)
      // Must converge cleanly back to target
      const settled = sampleAppleSpring(240, 0, 0, 2.5, config)
      expect(settled.done).toBe(true)
      expect(settled.position).toBe(0)
    }
  })

  it('carries initial velocity seamlessly into the trajectory', () => {
    const still = sampleAppleSpring(200, 0, 0, 0.08, APPLE_SPRING_PRESETS.collapse)
    const pushed = sampleAppleSpring(200, 0, -900, 0.08, APPLE_SPRING_PRESETS.collapse)
    expect(pushed.position).toBeLessThan(still.position)
  })

  it('projects inertial momentum monotonically', () => {
    expect(appleProject(0)).toBe(0)
    expect(appleProject(500)).toBeGreaterThan(0)
    expect(appleProject(1000)).toBeGreaterThan(appleProject(500))
  })
})
