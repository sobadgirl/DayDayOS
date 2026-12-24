import type { AppView } from '../../domain/types'
import { BOT_PROFILE_TABS, type BotProfileTab } from '../../features/bot-directory/types'

/** URL owns navigation. Cached backend data never decides which page is open. */
export type AppRoute = {
  view: AppView
  botId?: string
  botTab?: BotProfileTab
  tags?: string[]
  connectionTab?: 'connected' | 'catalog'
  profile?: string
  sessionId?: string
  newSession?: boolean
  archived?: boolean
  mode?: 'single' | 'group'
  /** Detail is a presentation of the same native conversation, not a new identity. */
  layout?: 'detail'
  filter?: string
  query?: string
  groupId?: string
  newGroup?: boolean
  projectId?: string
  boardId?: string
  path?: string
  file?: string
  previewFullscreen?: boolean
  cwd?: string
  immersive?: boolean
  workspacePanel?: string
  collapsedPanels?: string[]
  chatProfile?: string
  chatSession?: string
  redirect?: string
  notFound?: boolean
}
const enc = encodeURIComponent
const projectPanels = ['projects', 'tree', 'editor', 'chat', 'details', 'members', 'conversations', 'board']

export function parseRoute(hash: string): AppRoute {
  try {
    const [pathname, search = ''] = hash.replace(/^#/, '').split('?')
    const parts = (pathname === '/' ? '/home' : pathname || '/home').split('/').filter(Boolean).map(decodeURIComponent)
    const [page, owner, id] = parts
    const q = new URLSearchParams(search)
    const filter = q.get('profile') || ''
    const query = q.get('q') || ''
    if (page === 'home' && parts.length === 1) return { view: 'home' }
    if (page === 'login' && parts.length === 1) {
      const redirect = q.get('redirect')
      return { view: 'login', ...(redirect && redirect.startsWith('#/') && !redirect.startsWith('#/login') ? { redirect } : {}) }
    }
    if (page === 'bots' && parts.length <= 2) {
      const tab = q.get('tab')
      const tags = !owner ? [...new Set(q.getAll('tag').map(tag => tag.trim()).filter(Boolean))] : []
      return { view: 'bots', botId: owner, ...(query ? { query } : {}),
        ...(tags.length ? { tags } : {}),
        ...(owner && q.get('connections') === 'catalog' ? { connectionTab: 'catalog' } : {}),
        ...(owner && tab && BOT_PROFILE_TABS.includes(tab as BotProfileTab) ? { botTab: tab as BotProfileTab } : {}) }
    }
    if (page === 'sessions' && (parts.length === 1 || parts.length === 3)) return {
      view: 'sessions', mode: 'single', filter, query, profile: owner,
      ...(id && q.get('layout') === 'detail' ? { layout: 'detail' as const } : {}),
      ...(q.get('archived') === '1' && id !== 'new' ? { archived: true } : {}),
      ...(id ? { path: q.get('path') || undefined, file: q.get('file') || undefined, ...(q.get('file') && q.get('fullscreen') === '1' ? { previewFullscreen: true } : {}) } : {}),
      ...(id === 'new' ? { newSession: true, cwd: q.get('cwd') || undefined } : { sessionId: id })
    }
    if (page === 'groups' && (parts.length === 1 || parts.length === 3)) return {
      view: 'sessions', mode: 'group', filter, query, profile: owner, groupId: id,
      ...(id && q.get('layout') === 'detail' ? { layout: 'detail' as const } : {}),
      ...(!id && q.get('create') === '1' ? { newGroup: true } : {})
    }
    if (page === 'projects' && (parts.length === 1 || parts.length === 3)) return {
      view: 'projects', profile: owner, projectId: id, path: q.get('path') || undefined,
      file: q.get('file') || undefined, ...(q.get('file') && q.get('fullscreen') === '1' ? { previewFullscreen: true } : {}), immersive: Boolean(id && q.get('immersive') === '1'),
      ...(query ? { query } : {}),
      ...(projectPanels.includes(q.get('panel') ?? '') ? { workspacePanel: q.get('panel')! } : {}),
      ...(q.get('collapsed') ? { collapsedPanels: [...new Set(q.get('collapsed')!.split(',').filter(panel => projectPanels.includes(panel)))] } : {}),
      chatProfile: q.get('chatProfile') || undefined, chatSession: q.get('chatSession') || undefined
    }
    if (page === 'boards' && parts.length <= 2) return { view: 'boards', boardId: owner }
    if (page === 'hubs' && parts.length === 1) return { view: 'hubs' }
    if (page === 'files' && parts.length === 1) return {
      view: 'files', profile: q.get('profile') || undefined, path: q.get('path') || undefined,
      file: q.get('file') || undefined, ...(q.get('file') && q.get('fullscreen') === '1' ? { previewFullscreen: true } : {}), cwd: q.get('cwd') || undefined, immersive: q.get('immersive') === '1',
      chatProfile: q.get('chatProfile') || undefined, chatSession: q.get('chatSession') || undefined
    }
    return { view: 'home', notFound: true }
  } catch { return { view: 'home', notFound: true } }
}

export function routeHref(route: AppRoute): string {
  const q = new URLSearchParams()
  let path = `/${route.view}`
  if (route.view === 'login' && route.redirect?.startsWith('#/') && !route.redirect.startsWith('#/login')) {
    q.set('redirect', route.redirect)
  }
  if (route.view === 'bots' && route.botId) {
    path += `/${enc(route.botId)}`
    if (route.botTab) q.set('tab', route.botTab)
    if (route.connectionTab === 'catalog') q.set('connections', 'catalog')
  }
  if (route.view === 'bots' && !route.botId) {
    for (const tag of route.tags ?? []) {
      if (tag) q.append('tag', tag)
    }
  }
  if (route.view === 'bots' && route.query) q.set('q', route.query)
  if (route.view === 'sessions') {
    path = route.mode === 'group' ? '/groups' : '/sessions'
    const id = route.mode === 'group' ? route.groupId : route.newSession ? 'new' : route.sessionId
    if (route.profile && id) path += `/${enc(route.profile)}/${enc(id)}`
    if (route.profile && id && route.layout === 'detail') q.set('layout', 'detail')
    if (route.filter && route.filter !== 'all') q.set('profile', route.filter)
    if (route.query) q.set('q', route.query)
    if (route.mode !== 'group' && route.archived && !route.newSession) q.set('archived', '1')
    if (route.mode === 'group' && route.newGroup && !route.groupId) q.set('create', '1')
    if (route.newSession && route.cwd) q.set('cwd', route.cwd)
  }
  if (route.view === 'projects') {
    if (route.profile && route.projectId) path += `/${enc(route.profile)}/${enc(route.projectId)}`
    if (route.immersive) q.set('immersive', '1')
    if (route.chatProfile) q.set('chatProfile', route.chatProfile)
    if (route.chatSession) q.set('chatSession', route.chatSession)
    if (route.query) q.set('q', route.query)
    if (projectPanels.includes(route.workspacePanel ?? '')) q.set('panel', route.workspacePanel!)
    const collapsed = projectPanels.filter(panel => route.collapsedPanels?.includes(panel))
    if (collapsed.length) q.set('collapsed', collapsed.join(','))
  }
  if (route.view === 'boards' && route.boardId) path += `/${enc(route.boardId)}`
  if (route.view === 'files') {
    if (route.profile) q.set('profile', route.profile)
    if (route.cwd) q.set('cwd', route.cwd)
    if (route.immersive) q.set('immersive', '1')
    if (route.chatProfile) q.set('chatProfile', route.chatProfile)
    if (route.chatSession) q.set('chatSession', route.chatSession)
  }
  if (route.view === 'projects' || route.view === 'files' || route.view === 'sessions' && route.mode !== 'group' && (route.sessionId || route.newSession)) {
    if (route.path) q.set('path', route.path)
    if (route.file) {
      q.set('file', route.file)
      if (route.previewFullscreen) q.set('fullscreen', '1')
    }
  }
  return `#${path}${q.size ? `?${q}` : ''}`
}
