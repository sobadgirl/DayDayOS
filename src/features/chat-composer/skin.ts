// Desktop command names, mapped onto DayDayOS's light surface and ink tokens.
// The native DayDayOS palette always comes from tokens.css, including future revisions.
type Skin = { label: string; canvas: string; paper: string; ink: string; accent: string }
const skins = new Map<string, Skin>([
  ['portal', { label: 'Portal', canvas: '#efedf7', paper: '#fdfcff', ink: '#26233b', accent: '#6849c6' }],
  ['nous', { label: 'Nous', canvas: '#edf0fa', paper: '#ffffff', ink: '#22252d', accent: '#4148d9' }],
  ['github', { label: 'GitHub', canvas: '#eef1f4', paper: '#ffffff', ink: '#1f2328', accent: '#0969da' }],
  ['catppuccin', { label: 'Catppuccin', canvas: '#e6e9ef', paper: '#eff1f5', ink: '#4c4f69', accent: '#8839ef' }],
  ['everforest', { label: 'Everforest', canvas: '#eeefdf', paper: '#fdf6e3', ink: '#354742', accent: '#54742e' }],
  ['solarized', { label: 'Solarized', canvas: '#eee8d5', paper: '#fdf6e3', ink: '#364d53', accent: '#137370' }],
  ['nous-alt', { label: 'Nous Alt', canvas: '#e5edf5', paper: '#f9fbff', ink: '#1d2a44', accent: '#3855af' }],
  ['classic', { label: 'Classic Hermes', canvas: '#f4ecd9', paper: '#fffcf5', ink: '#332a1b', accent: '#916500' }],
  ['midnight', { label: 'Midnight', canvas: '#e4e6f3', paper: '#f6f7ff', ink: '#16213e', accent: '#394588' }],
  ['ember', { label: 'Ember', canvas: '#f7e8e1', paper: '#fff9f6', ink: '#3e241e', accent: '#b13f21' }],
  ['mono', { label: 'Mono', canvas: '#eeeeee', paper: '#ffffff', ink: '#242424', accent: '#454545' }],
  ['noir', { label: 'Noir', canvas: '#dedede', paper: '#fafafa', ink: '#080808', accent: '#171717' }],
  ['slate', { label: 'Slate', canvas: '#e5eaf0', paper: '#fbfcfe', ink: '#1e293b', accent: '#405a82' }],
  ['cyberpunk', { label: 'Cyberpunk', canvas: '#eee5fb', paper: '#fdf8ff', ink: '#2a1044', accent: '#981680' }]
])
const aliases = new Map([['default', 'daydayos'], ['ares', 'ember'], ['hermes', 'classic'], ['gold', 'classic'], ['nous-light', 'nous']])
export const skinNames = ['daydayos', ...skins.keys()]
const label = (name: string) => skins.get(name)?.label ?? 'DayDayOS'
const preference = (profile: string) => 'daydayos.chat.skin.v1.' + profile

function apply(name: string) {
  const root = document.documentElement
  const skin = skins.get(name)
  const properties = {
    bg: skin?.canvas, panel: skin?.paper, ink: skin?.ink, accent: skin?.accent,
    'accent-ink': '#fff',
    'accent-soft': 'color-mix(in srgb, var(--accent) 10%, transparent)',
    'accent-line': 'color-mix(in srgb, var(--accent) 40%, transparent)',
    raise: 'color-mix(in srgb, var(--panel) 64%, var(--bg))',
    hover: 'color-mix(in srgb, var(--ink) 6%, var(--panel))',
    'ink-2': 'color-mix(in srgb, var(--ink) 83%, var(--panel))',
    mute: 'color-mix(in srgb, var(--ink) 72%, var(--panel))',
    faint: 'color-mix(in srgb, var(--ink) 58%, var(--panel))',
    line: 'color-mix(in srgb, var(--ink) 10%, transparent)',
    'line-2': 'color-mix(in srgb, var(--ink) 17%, transparent)'
  }
  for (const [key, value] of Object.entries(properties)) {
    if (skin && value) root.style.setProperty('--' + key, value)
    else root.style.removeProperty('--' + key)
  }
  if (skin) root.dataset.skin = name
  else delete root.dataset.skin
}

export function applySavedSkin(profile: string): void {
  let saved: string | null = null
  try { saved = window.localStorage.getItem(preference(profile)) } catch { /* Storage disabled. */ }
  apply(saved ?? 'daydayos')
}

export function runSkinCommand(argument: string, profile: string): string {
  const arg = argument.trim().toLowerCase()
  const active = document.documentElement.dataset.skin ?? 'daydayos'
  if (['list', 'ls', 'status'].includes(arg)) {
    const lines = skinNames.map(name => (name === active ? '* ' : '  ') + name.padEnd(12) + label(name))
    return ['可用主题（* 为当前主题）', ...lines, '输入 /skin 轮换，输入 /skin default 恢复原配色。'].join('\n')
  }
  const next = skinNames[(skinNames.indexOf(active) + 1) % skinNames.length]
  const name = !arg || arg === 'next' ? next : aliases.get(arg) ?? skinNames.find(key => key === arg || label(key).toLowerCase() === arg)
  if (!name) return '找不到该主题。输入 /skin list 查看可用主题。'
  apply(name)
  const report = '已切换到 ' + label(name) + ' 主题。'
  try {
    if (name === 'daydayos') window.localStorage.removeItem(preference(profile))
    else window.localStorage.setItem(preference(profile), name)
    return report
  } catch {
    return report + '浏览器限制了本地存储，本次选择仅在当前页面生效。'
  }
}
