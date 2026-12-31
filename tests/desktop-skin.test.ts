// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applySavedSkin, runSkinCommand, skinNames } from '../src/features/chat-composer/skin'

const root = document.documentElement
const command = (arg = '') => runSkinCommand(arg, 'developer')
const accent = () => root.style.getPropertyValue('--accent')

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  applySavedSkin('developer')
  root.style.removeProperty('--chat-font-size')
})

describe('Desktop /skin over DayDayOS tokens', () => {
  it('keeps the original tokens until requested, cycles through every palette and restores the stylesheet', () => {
    root.style.setProperty('--chat-font-size', '18px')
    applySavedSkin('developer')
    expect(root.style.getPropertyValue('--panel')).toBe('')
    expect(command('status')).toContain('* daydayos')
    const accents = new Set<string>()
    for (const name of skinNames.slice(1)) {
      command()
      expect(root.dataset.skin).toBe(name)
      expect(root.style.getPropertyValue('--panel')).toMatch(/^#[a-f0-9]{6}$/)
      accents.add(accent())
    }
    expect(accents.size).toBe(skinNames.length - 1)
    command('next')
    expect(root.dataset.skin).toBeUndefined()
    expect(accent()).toBe('')
    expect(root.style.getPropertyValue('--panel')).toBe('')
    expect(root.style.getPropertyValue('--chat-font-size')).toBe('18px')
  })

  it('accepts Desktop aliases and display labels, and reads status without applying another theme', () => {
    for (const [raw, expected] of [['ares', 'ember'], ['gold', 'classic'], ['hermes', 'classic'], ['nous-light', 'nous'], [' Classic Hermes ', 'classic']]) {
      command(raw)
      expect(root.dataset.skin).toBe(expected)
    }
    expect(command('ls')).toContain('* classic')
    expect(command('list')).toContain('Cyberpunk')
    expect(command('__proto__')).toContain('找不到')
    expect(root.dataset.skin).toBe('classic')
    command('default')
    expect(root.dataset.skin).toBeUndefined()
  })

  it('isolates profiles, drops invalid stored values, and restores choices on reload', () => {
    command('Nous')
    const key = localStorage.key(0)!
    applySavedSkin('other')
    expect(accent()).toBe('')
    runSkinCommand('solarized', 'other')
    applySavedSkin('developer')
    expect(root.dataset.skin).toBe('nous')
    localStorage.setItem(key, 'url(https://invalid.example)')
    applySavedSkin('developer')
    expect(accent()).toBe('')
    applySavedSkin('other')
    expect(root.dataset.skin).toBe('solarized')
  })

  it('applies a temporary choice if storage is unavailable and explains its scope', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable') })
    expect(command('mono')).toContain('当前页面')
    expect(root.dataset.skin).toBe('mono')
    expect(command('status')).toContain('* mono')
  })
})
