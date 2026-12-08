// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { BotAvatar, botAvatarColor, botAvatarTraits } from '../src/components/BotAvatar'

afterEach(cleanup)

describe('BotAvatar', () => {
  it('derives deterministic traits and colors from bot.id', () => {
    const a1 = botAvatarTraits('designer')
    const a2 = botAvatarTraits('designer')
    const b = botAvatarTraits('developer')
    expect(a1).toEqual(a2)
    expect(botAvatarColor('designer')).toBe(a1.accent)
    expect(a1).not.toEqual(b)
  })

  it('renders standalone DayDayOS-derived SVG with unique mask ids and state classes', () => {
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
    expect(roots[0].querySelector('svg.ba-svg .ba-back-d')).toBeTruthy()
    expect(roots[0].querySelector('svg.ba-svg .ba-front-d')).toBeTruthy()

    expect(roots[1].classList.contains('ba-state-error')).toBe(true)
    expect(roots[1].classList.contains('is-online')).toBe(false)
    expect(roots[1].getAttribute('aria-label')).toBe('Beta 头像')

    const masks = [...container.querySelectorAll('mask')].map(el => el.id)
    expect(new Set(masks).size).toBe(masks.length)
  })
})
