// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { BrandMark } from '../src/components/BrandMark'
import { LoginView } from '../src/components/LoginView'
import { Sidebar } from '../src/components/Sidebar'

afterEach(cleanup)

describe('DayDayOS brand mark', () => {
  it('renders an inline SVG with unique mask ids across multiple instances', () => {
    const { container } = render(
      <>
        <BrandMark />
        <BrandMark small />
      </>
    )
    const marks = screen.getAllByLabelText('DayDayOS')
    expect(marks).toHaveLength(2)
    expect(marks[0].className).toBe('brand-mark')
    expect(marks[1].className).toBe('brand-mark brand-mark-small')

    const masks = Array.from(container.querySelectorAll('mask'))
    expect(masks).toHaveLength(2)
    expect(masks[0].id).not.toBe('')
    expect(masks[0].id).not.toBe(masks[1].id)
    expect(container.querySelectorAll('path[mask]')[0].getAttribute('mask')).toBe(`url(#${masks[0].id})`)
    expect(container.querySelectorAll('path[mask]')[1].getAttribute('mask')).toBe(`url(#${masks[1].id})`)
  })

  it('displays DayDayOS branding in Sidebar and LoginView', () => {
    const sidebar = render(
      <Sidebar
        activeView="home"
        recentGroups={[]}
        recentsLoading={false}
        recentsError=""
        onRetryRecents={() => {}}
        onOpenRecent={() => {}}
        onViewChange={() => {}}
        connected={false}
        onProjectAction={() => {}}
        onSessionAction={() => {}}
        onOpenInNewTab={() => {}}
      />
    )
    expect(sidebar.getByLabelText('DayDayOS')).toBeTruthy()
    expect(sidebar.container.querySelector('.ps-brand strong')?.textContent).toBe('DayDayOS')

    cleanup()
    const login = render(<LoginView providers={[]} onLogin={async () => {}} />)
    expect(login.getByLabelText('DayDayOS')).toBeTruthy()
    expect(login.getByText('DayDayOS')).toBeTruthy()
  })
})
