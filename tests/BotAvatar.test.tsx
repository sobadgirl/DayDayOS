// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { BotAvatar, botAvatarColor, botAvatarTraits } from '../src/components/BotAvatar'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('BotAvatar', () => {
  it('derives deterministic traits and colors from bot.id', () => {
    const a1 = botAvatarTraits('designer')
    const a2 = botAvatarTraits('designer')
    const b = botAvatarTraits('developer')
    expect(a1).toEqual(a2)
    expect(botAvatarColor('designer')).toBe(a1.accent)
    expect(a1.runDuration).not.toBe(b.runDuration)
    expect(a1.runDelay).not.toBe(b.runDelay)
  })

  it('preserves individual breathing, blinking and jumping across size, name and state changes', () => {
    const { container, rerender } = render(<BotAvatar bot={{ id: 'designer' }} size={22} />)
    const timing = () => {
      const root = container.querySelector<HTMLElement>('.ba-root')!
      return ['breathe', 'blink', 'run'].map(motion => [
        root.style.getPropertyValue(`--ba-${motion}-duration`),
        root.style.getPropertyValue(`--ba-${motion}-delay`),
      ])
    }
    const original = timing()
    expect(original).toEqual([['5.08s', '-3.66s'], ['5.85s', '-2.98s'], ['1.3s', '-0.17s']])
    for (const state of ['running', 'blocked', 'idle'] as const) {
      rerender(<BotAvatar bot={{ id: 'designer', name: 'Renamed' }} size={52} state={state} />)
      expect(container.querySelector(`.ba-state-${state}[data-avatar-state="${state}"]`)).toBeTruthy()
      expect(timing()).toEqual(original)
    }
    rerender(<BotAvatar bot={{ id: 'developer' }} state="running" />)
    timing().forEach((pair, index) => expect(pair).not.toEqual(original[index]))
  })

  it('keeps the eyes on the moving front layer and isolates each back mask', () => {
    const { container } = render(
      <>
        <BotAvatar bot={{ id: 'alpha', name: 'Alpha', online: true }} size={48} state="running" />
        <BotAvatar bot={{ id: 'beta', name: 'Beta', online: false }} state="error" aria-label="Beta 头像" />
      </>,
    )
    const roots = container.querySelectorAll('.ba-root')
    expect(roots).toHaveLength(2)

    expect(roots[0].classList.contains('ba-state-running')).toBe(true)
    expect(roots[0].classList.contains('is-online')).toBe(true)
    expect((roots[0] as HTMLElement).style.width).toBe('48px')
    expect(roots[0].getAttribute('aria-hidden')).toBe('true')

    expect(roots[1].classList.contains('ba-state-error')).toBe(true)
    expect(roots[1].classList.contains('is-online')).toBe(false)
    expect(roots[1].getAttribute('aria-label')).toBe('Beta 头像')

    const masks = [...roots].map(root => {
      expect(root.querySelector('span.ba-front-layer svg.ba-svg path.ba-front-d')).toBeTruthy()
      expect(root.querySelector('span.ba-front-layer span.ba-eyes svg.ba-svg .ba-eye-cutout')).toBeTruthy()
      const back = root.querySelector('span.ba-back-layer svg.ba-svg')!
      const mask = back.querySelector('mask')!
      expect(mask.id).toBeTruthy()
      expect(back.querySelector('.ba-back-d')?.closest('[mask]')?.getAttribute('mask')).toBe(`url(#${mask.id})`)
      return mask.id
    })
    expect(new Set(masks).size).toBe(2)
  })

  it('marks only offscreen avatars for pause, resumes them on return and unregisters on removal', () => {
    const observed = new Set<Element>()
    let notify!: (entries: Pick<IntersectionObserverEntry, 'target' | 'isIntersecting'>[]) => void
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof notify) { notify = callback }
      observe(target: Element) { observed.add(target) }
      unobserve(target: Element) { observed.delete(target) }
    })
    const { container, unmount } = render(<>
      <BotAvatar bot={{ id: 'alpha' }} state="running" />
      <BotAvatar bot={{ id: 'beta' }} />
    </>)
    const [alpha, beta] = container.querySelectorAll('.ba-root')
    expect(observed).toEqual(new Set([alpha, beta]))
    notify([{ target: alpha, isIntersecting: false }, { target: beta, isIntersecting: true }])
    expect(alpha.hasAttribute('data-ba-offscreen')).toBe(true)
    expect(beta.hasAttribute('data-ba-offscreen')).toBe(false)
    notify([{ target: alpha, isIntersecting: true }])
    expect(alpha.hasAttribute('data-ba-offscreen')).toBe(false)
    expect(alpha.getAttribute('data-avatar-state')).toBe('running')
    unmount()
    expect(observed.size).toBe(0)
  })
})
