// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Pet } from '../src/features/chat-composer/pet'

const owner = { profile: 'studio', sessionId: 'runtime-3', onClose: vi.fn() }
const current = {
  enabled: true, slug: 'otis', displayName: 'Otis', scale: .5, mime: 'image/png',
  spritesheetBase64: 'iVBORw0KGgo=', frameW: 192, frameH: 208, stateRows: ['idle'], framesPerState: 8, loopMs: 1100
}
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('reads only the active local sprite until explicit gallery consent and saves the acknowledged scale once', async () => {
  const request = vi.fn().mockResolvedValueOnce(current).mockResolvedValueOnce({ ok: true, scale: 3 })
  render(<Pet {...owner} argument="scale 6" request={request} />)
  const sprite = await screen.findByAltText('Otis')
  expect(sprite.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
  expect(request).toHaveBeenCalledExactlyOnceWith('pet.info', { profile: 'studio' })
  fireEvent.click(screen.getByText('保存缩放'))
  await screen.findByText(/已保存/)
  expect(request.mock.calls[1]).toEqual(['pet.scale', { profile: 'studio', scale: 3 }])
})

it('only allows installed choices, handles cancelled adoption and rereads native state after adoption and disable', async () => {
  const request = vi.fn().mockResolvedValueOnce({ enabled: false }).mockResolvedValueOnce({ pets: [
    { installed: false, slug: 'remote', displayName: 'Never download', spritesheetUrl: 'https://example.test/unused' },
    { installed: true, slug: current.slug, displayName: current.displayName }
  ] }).mockResolvedValueOnce({ ok: true, slug: current.slug }).mockResolvedValueOnce(current)
    .mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ enabled: false })
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  render(<Pet {...owner} argument="list" request={request} />)
  fireEvent.click(await screen.findByText('查看本机宠物'))
  const row = await screen.findByText('Otis')
  expect(screen.queryByText('Never download')).toBeNull()
  fireEvent.click(row)
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(row)
  fireEvent.click(await screen.findByText('停用'))
  await screen.findByText(/未启用/)
  expect(request.mock.calls).toEqual([
    ['pet.info', { profile: 'studio' }], ['pet.gallery', { profile: 'studio', localOnly: true }],
    ['pet.select', { profile: 'studio', slug: current.slug }], ['pet.info', { profile: 'studio' }],
    ['pet.disable', { profile: 'studio' }], ['pet.info', { profile: 'studio' }]
  ])
})

it('never loads an absent generator, remote image URL, or stale BOT response', async () => {
  let finish!: (data: unknown) => void
  const request = vi.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ ...current, mime: 'image/svg+xml', spritesheetBase64: 'https://remote.invalid/missing.svg' })
  const view = render(<Pet {...owner} argument="hatch fox" request={request} />)
  await screen.findByRole('alert')
  expect(request).not.toHaveBeenCalled()
  view.rerender(<Pet {...owner} request={request} />)
  view.rerender(<Pet {...owner} profile="other" request={request} />)
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  await act(async () => finish({ ...current, displayName: 'stale bot' }))
  expect(screen.queryByText('stale bot')).toBeNull()
  expect(view.container.querySelector('img')).toBeNull()
  expect(request).toHaveBeenLastCalledWith('pet.info', { profile: 'other' })
})
