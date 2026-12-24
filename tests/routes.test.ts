import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref, type AppRoute } from '../src/app/routing/routes'

describe('hash routes', () => {
  it.each(['', '#', '#/home'])('opens home for the default entry %j', hash => {
    expect(parseRoute(hash)).toEqual({ view: 'home' })
  })

  const routes: Array<[string, AppRoute]> = [
    ['BOT directory', { view: 'bots' }],
    ['filtered BOT directory', { view: 'bots', query: '设计 部门' }],
    ['tag-filtered BOT directory', { view: 'bots', tags: ['大馨AI+IP', '个人助理'] }],
    ['tag- and query-filtered BOT directory', { view: 'bots', tags: ['研究'], query: '设计' }],
    ['BOT profile', { view: 'bots', botId: 'designer' }],
    ['BOT skills', { view: 'bots', botId: 'designer', botTab: 'skills' }],
    ['BOT projects', { view: 'bots', botId: 'designer', botTab: 'projects' }],
    ['BOT scheduled tasks', { view: 'bots', botId: 'designer', botTab: 'automation' }],
    ['BOT connector market', { view: 'bots', botId: 'designer', botTab: 'mcp', connectionTab: 'catalog' }],
    ['session list', { view: 'sessions', mode: 'single' }],
    ['filtered session list', { view: 'sessions', mode: 'single', filter: 'designer', query: '草稿' }],
    ['archived session list', { view: 'sessions', mode: 'single', archived: true, filter: 'designer', query: '已完成' }],
    ['archived session file deep link', { view: 'sessions', mode: 'single', archived: true, profile: 'designer', sessionId: 'stored-1', path: '/工作 目录', file: '/工作 目录/说明.md' }],
    ['selected session', { view: 'sessions', mode: 'single', profile: 'developer', sessionId: 'session-1', filter: 'developer', query: '网页' }],
    ['focused single chat', { view: 'sessions', mode: 'single', layout: 'detail', profile: 'developer', sessionId: 'session-1', file: '/work/a.md' }],
    ['focused group chat', { view: 'sessions', mode: 'group', layout: 'detail', profile: 'designer', groupId: 'room-1' }],
    ['focused new single chat', { view: 'sessions', mode: 'single', layout: 'detail', profile: 'designer', newSession: true }],
    ['new session with cwd', { view: 'sessions', mode: 'single', profile: 'developer', newSession: true, cwd: '/work/project', filter: 'developer' }],
    ['group list', { view: 'sessions', mode: 'group' }],
    ['selected native group', { view: 'sessions', mode: 'group', profile: 'default', groupId: 'room-1', filter: 'designer', query: '设计' }],
    ['project list', { view: 'projects' }],
    ['project files', { view: 'projects', profile: 'default', projectId: 'project-1', path: '/work/project/src', file: '/work/project/src/App.tsx' }],
    ['project workspace presentation', { view: 'projects', profile: 'default', projectId: 'project-1', query: '说明', workspacePanel: 'details', collapsedPanels: ['projects', 'tree'] }],
    ['project chat presentation', { view: 'projects', profile: 'default', projectId: 'project-1', workspacePanel: 'chat', collapsedPanels: ['tree', 'editor'] }],
    ['immersive project chat', { view: 'projects', profile: 'default', projectId: 'project-1', immersive: true, chatProfile: 'designer', chatSession: 'session-1' }],
    ['board list', { view: 'boards' }],
    ['selected board', { view: 'boards', boardId: 'product-board' }],
    ['files', { view: 'files', profile: 'designer', path: '/work/design', file: '/work/design/brief.md' }],
    ['immersive workspace', { view: 'files', profile: 'default', path: '/work', immersive: true, chatProfile: 'designer', chatSession: 'session-1' }],
    ['immersive default workspace without a selected chat', { view: 'files', immersive: true }],
    ['workspace with retained chat selection outside immersion', { view: 'files', profile: 'default', immersive: false, chatProfile: 'designer', chatSession: 'session-1' }],
  ]

  it.each(routes)('restores %s from its shareable URL', (_name, route) => {
    const href = routeHref(route)
    const restored = parseRoute(href)
    expect(restored).toMatchObject(route)
    expect(restored.notFound).not.toBe(true)
    expect(routeHref(restored)).toBe(href)
  })

  it('encodes profile, session ID and query without treating their characters as route delimiters', () => {
    const route: AppRoute = {
      view: 'sessions', mode: 'single', profile: '设计/产品 #1', sessionId: 'session/with?query#&%',
      filter: '设计/产品 #1', query: '页面 ? 参数 & 进度 50% #1',
    }
    const href = routeHref(route)
    expect(href).toContain('%2F')
    expect(href.split('?')).toHaveLength(2)
    expect(parseRoute(href)).toMatchObject(route)
  })

  it('preserves encoded project paths and nested chat selection', () => {
    const route: AppRoute = {
      view: 'projects', profile: '产品 & 设计', projectId: '项目/一', path: '/work/项目 #1',
      file: '/work/项目 #1/方案?版本=2.md', immersive: true,
      chatProfile: '开发/一', chatSession: '会话?#&',
    }
    expect(parseRoute(routeHref(route))).toMatchObject(route)
  })

  it('preserves a workspace owner independently of the immersive chat owner and special path characters', () => {
    const route: AppRoute = {
      view: 'files', profile: '产品 & 设计', path: '/work/项目 #1', file: '/work/项目 #1/方案?版本=2.md',
      cwd: '/work/进入时的目录 第一版', immersive: true, chatProfile: '开发/一', chatSession: '会话?#&',
    }
    const href = routeHref(route)
    expect(href.split('?')).toHaveLength(2)
    expect(parseRoute(href)).toMatchObject(route)
    expect(parseRoute(href).projectId).toBeUndefined()
    expect(routeHref(parseRoute(href))).toBe(href)
  })

  it('keeps immersive cwd fixed when browsing another directory and preserves it on refresh', () => {
    const original: AppRoute = { view: 'files', profile: 'designer', cwd: '/工作目录/项目 一', path: '/工作目录/项目 一', immersive: true }
    const browsing = { ...original, path: '/工作目录/项目 一/设计 稿' }
    const restored = parseRoute(routeHref(browsing))
    expect(restored.cwd).toBe('/工作目录/项目 一')
    expect(restored.path).toBe('/工作目录/项目 一/设计 稿')
    expect(routeHref(restored)).toContain('cwd=%2F%E5%B7%A5%E4%BD%9C%E7%9B%AE%E5%BD%95%2F%E9%A1%B9%E7%9B%AE+%E4%B8%80')
    expect(parseRoute('#/files?cwd=')).toMatchObject({ cwd: undefined })
  })

  it.each(['', '0', 'false', 'true', '01', 'yes', '-1', '1 '])('does not open workspace immersion for noncanonical flag %j', flag => {
    expect(parseRoute(`#/files?profile=default&immersive=${encodeURIComponent(flag)}`).immersive).toBe(false)
  })

  it('preserves the ordinary files URL and opens immersion only for the exact native flag', () => {
    const ordinary: AppRoute = { view: 'files', profile: 'designer', path: '/work', file: '/work/a.md' }
    const href = routeHref(ordinary)
    expect(href).toBe('#/files?profile=designer&path=%2Fwork&file=%2Fwork%2Fa.md')
    expect(parseRoute(href)).toMatchObject({ ...ordinary, immersive: false })
    expect(parseRoute(`${href}&immersive=1`)).toMatchObject({ ...ordinary, immersive: true })
    expect(parseRoute('#/files?chatProfile=&chatSession=')).toMatchObject({ chatProfile: undefined, chatSession: undefined })
  })

  it('round-trips preview fullscreen only when a file is selected on supported routes', () => {
    const immersiveProject: AppRoute = {
      view: 'projects', profile: 'default', projectId: 'project-1',
      file: '/work/11-网页.html', immersive: true, previewFullscreen: true,
    }
    const projectHref = routeHref(immersiveProject)
    expect(projectHref).toContain('fullscreen=1')
    expect(parseRoute(projectHref)).toMatchObject(immersiveProject)

    const filesRoute: AppRoute = { view: 'files', profile: 'designer', file: '/work/demo.html', previewFullscreen: true }
    expect(parseRoute(routeHref(filesRoute))).toMatchObject(filesRoute)

    const sessionRoute: AppRoute = {
      view: 'sessions', mode: 'single', profile: 'designer', sessionId: 's1',
      file: '/work/demo.html', previewFullscreen: true,
    }
    expect(parseRoute(routeHref(sessionRoute))).toMatchObject(sessionRoute)

    // 没有 file 参数时，不保留或输出 fullscreen=1。
    expect(routeHref({ view: 'projects', profile: 'default', projectId: 'project-1', immersive: true, previewFullscreen: true })).not.toContain('fullscreen=')
    expect(parseRoute('#/projects/default/project-1?immersive=1&fullscreen=1').previewFullscreen).toBeUndefined()
    for (const flag of ['', '0', 'false', 'true', 'yes']) {
      expect(parseRoute(`#/files?file=%2Fwork%2Fa.html&fullscreen=${encodeURIComponent(flag)}`).previewFullscreen).toBeUndefined()
    }
  })

  it.each(['', 'all'])('normalizes the all-BOT filter %j without selecting a session', filter => {
    const href = routeHref({ view: 'sessions', mode: 'single', filter })
    expect(href).toBe('#/sessions')
    expect(parseRoute(href)).toMatchObject({ view: 'sessions', mode: 'single', filter: '', query: '' })
    expect(parseRoute(href).sessionId).toBeUndefined()
    expect(parseRoute(href).profile).toBeUndefined()
  })

  it('keeps a BOT filter separate from the owner of the selected session', () => {
    const route = parseRoute('#/sessions/developer/session-1?profile=designer&q=review')
    expect(route).toMatchObject({ profile: 'developer', sessionId: 'session-1', filter: 'designer', query: 'review' })
  })

  it.each(['single', 'group'] as const)('does not infer a selected conversation from the %s list filter', mode => {
    const parsed = parseRoute(routeHref({ view: 'sessions', mode, filter: 'designer' }))
    expect(parsed.filter).toBe('designer')
    expect(parsed.profile).toBeUndefined()
    expect(parsed.sessionId).toBeUndefined()
    expect(parsed.groupId).toBeUndefined()
    expect(parsed.newSession).not.toBe(true)
  })

  it('distinguishes a new single chat from a native group whose ID is new', () => {
    expect(parseRoute('#/sessions/designer/new?cwd=%2Fwork')).toMatchObject({ newSession: true, cwd: '/work' })
    expect(parseRoute('#/sessions/designer/new').sessionId).toBeUndefined()
    expect(parseRoute('#/groups/designer/new')).toMatchObject({ mode: 'group', groupId: 'new' })
    expect(parseRoute('#/groups/designer/new').newSession).toBeUndefined()
  })
  it('only enables the archived list for the canonical archived=1 flag', () => {
    expect(parseRoute('#/sessions?archived=1')).toMatchObject({ mode: 'single', archived: true })
    for (const value of ['', '0', 'true', 'false', '01', '1 ', 'yes']) expect(parseRoute(`#/sessions?archived=${encodeURIComponent(value)}`).archived).toBeUndefined()
  })
  it('clears archive mode when opening a new conversation in both parsing and serialization', () => {
    const href = routeHref({ view: 'sessions', mode: 'single', profile: 'designer', newSession: true, archived: true, cwd: '/工作' })
    expect(href).not.toContain('archived=')
    expect(parseRoute('#/sessions/designer/new?archived=1&cwd=%2Fwork')).toMatchObject({ newSession: true, cwd: '/work' })
    expect(parseRoute('#/sessions/designer/new?archived=1').archived).toBeUndefined()
  })
  it('never carries single-session archive filtering into native group routing', () => {
    const href = routeHref({ view: 'sessions', mode: 'group', profile: 'default', groupId: 'room', archived: true })
    expect(href).toBe('#/groups/default/room')
    expect(parseRoute('#/groups/default/room?archived=1').archived).toBeUndefined()
    expect(parseRoute('#/groups?create=1&archived=1')).toMatchObject({ mode: 'group', newGroup: true })
    expect(parseRoute('#/groups?create=1&archived=1').archived).toBeUndefined()
  })

  it.each([
    '#/unknown', '#/home/extra', '#/bots/designer/extra', '#/sessions/designer',
    '#/sessions/designer/session-1/extra', '#/groups/default', '#/projects/default',
    '#/projects/default/project-1/extra', '#/boards/board/extra', '#/files/extra', '#/bots/%E0%A4%A',
  ])('returns an explicit not-found route for invalid input %s', hash => {
    expect(parseRoute(hash)).toEqual({ view: 'home', notFound: true })
  })
})

it('keeps legacy selected URLs in browse layout and ignores detail without a concrete chat', () => {
  for (const href of ['#/sessions/designer/thread', '#/groups/default/room', '#/sessions?layout=detail', '#/groups?layout=detail&create=1', '#/sessions/designer/thread?layout=unknown']) {
    expect(parseRoute(href).layout).toBeUndefined()
  }
  expect(routeHref({ view: 'sessions', mode: 'single', layout: 'detail' })).toBe('#/sessions')
})
