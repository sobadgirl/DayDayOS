// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { Annotation, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cmYjsSyncExtension } from '../src/features/collab/cm-yjs-sync'
import {
  buildDiskMarkdownFromCollab,
  parseMarkdownForCollabSeed,
  useProjectCollab,
  wsUrlToHttpBase,
} from '../src/features/collab/useProjectCollab'
import { YjsCollabDoc, type CollabAwarenessLike } from '../src/features/collab/yjs-collab-doc'
import type { LiveFileSync } from '../src/features/live-file/sync-engine'

vi.mock('../src/features/hub/service', () => ({
  fetchProjectHubBinding: vi.fn(),
  mintProjectHubSyncTicket: vi.fn(),
}))

import { fetchProjectHubBinding, mintProjectHubSyncTicket } from '../src/features/hub/service'

const mockedFetchBinding = vi.mocked(fetchProjectHubBinding)
const mockedMintTicket = vi.mocked(mintProjectHubSyncTicket)

function createAwarenessPair(): [CollabAwarenessLike & { bindClient(id: number): void }, CollabAwarenessLike & { bindClient(id: number): void }] {
  const states = new Map<number, Record<string, unknown>>()
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const fn of Array.from(listeners)) fn()
  }
  const make = () => {
    let clientID = 0
    return {
      get clientID() { return clientID },
      bindClient(id: number) { clientID = id },
      getLocalState: () => states.get(clientID) ?? null,
      setLocalState: (state: Record<string, unknown> | null) => {
        if (state === null) states.delete(clientID)
        else states.set(clientID, { ...state })
        emit()
      },
      setLocalStateField: (field: string, value: unknown) => {
        states.set(clientID, { ...(states.get(clientID) ?? {}), [field]: value })
        emit()
      },
      getStates: () => states,
      on: (_event: 'change' | 'update', listener: (...args: unknown[]) => void) => { listeners.add(listener as () => void) },
      off: (_event: 'change' | 'update', listener: (...args: unknown[]) => void) => { listeners.delete(listener as () => void) },
    }
  }
  return [make(), make()]
}

const flushMicrotasks = async () => {
  await new Promise(resolve => setTimeout(resolve, 0))
}

describe('cmYjsSyncExtension', () => {
  beforeAll(() => {
    // jsdom omits Range layout geometry methods that CodeMirror's rAF measure pass invokes.
    if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} } as unknown as DOMRectList)
    }
    if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
    }
  })
  const cleanups: Array<() => void> = []

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.()
  })

  it('syncs two CodeMirror views bidirectionally with Chinese text, isolates undo, avoids echo loops, and renders remote cursors', async () => {
    const extA = Annotation.define<boolean>()
    const extB = Annotation.define<boolean>()
    const [awA, awB] = createAwarenessPair()
    const docA = new YjsCollabDoc('doc:01CM', { persistOffline: false, awareness: awA, initial: { body: '初始正文\n' } })
    const docB = new YjsCollabDoc('doc:01CM', { persistOffline: false, awareness: awB })
    awA.bindClient(docA.ydoc.clientID)
    awB.bindClient(docB.ydoc.clientID)
    docB.applyYjsUpdate(docA.encodeYjsUpdate())

    let echoGuardA = 0
    let echoGuardB = 0
    const offSyncA = docA.ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote-peer') return
      echoGuardA += 1
      if (echoGuardA > 20) throw new Error('Echo loop detected on peer A')
      docB.applyYjsUpdate(update, 'remote-peer')
    })
    const offSyncB = docB.ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote-peer') return
      echoGuardB += 1
      if (echoGuardB > 20) throw new Error('Echo loop detected on peer B')
      docA.applyYjsUpdate(update, 'remote-peer')
    })

    const hostA = document.createElement('div')
    const hostB = document.createElement('div')
    document.body.append(hostA, hostB)

    const viewA = new EditorView({
      parent: hostA,
      state: EditorState.create({
        doc: docA.getBody(),
        extensions: [
          history(),
          cmYjsSyncExtension({ doc: docA, externalAnnotation: extA, userName: 'Alice', userColor: '#2563eb' }),
        ],
      }),
    })
    const viewB = new EditorView({
      parent: hostB,
      state: EditorState.create({
        doc: docB.getBody(),
        extensions: [
          history(),
          cmYjsSyncExtension({ doc: docB, externalAnnotation: extB, userName: 'Bob', userColor: '#059669' }),
        ],
      }),
    })

    cleanups.push(() => {
      viewA.destroy()
      viewB.destroy()
      hostA.remove()
      hostB.remove()
      docA.ydoc.off('update', offSyncA)
      docB.ydoc.off('update', offSyncB)
      docA.destroy()
      docB.destroy()
    })

    // Peer A inserts Chinese text at the start.
    viewA.dispatch({
      changes: { from: 0, to: 0, insert: '甲：' },
      selection: { anchor: 2 },
    })
    expect(viewB.state.doc.toString()).toBe('甲：初始正文\n')
    expect(docA.getBody()).toBe(docB.getBody())

    // Peer B appends text and selects a range.
    const endB = viewB.state.doc.length
    viewB.dispatch({
      changes: { from: endB, to: endB, insert: '乙：完成' },
      selection: { anchor: endB, head: endB + 4 },
    })
    expect(viewA.state.doc.toString()).toBe('甲：初始正文\n乙：完成')

    // Undo on Peer A reverts only Alice's edit and keeps Bob's edit.
    expect(undo(viewA)).toBe(true)
    expect(viewA.state.doc.toString()).toBe('初始正文\n乙：完成')
    expect(viewB.state.doc.toString()).toBe('初始正文\n乙：完成')

    // Remote cursor & selection decorations render for Bob on Alice's view.
    await flushMicrotasks()
    const cursorEl = hostA.querySelector('.cm-collab-cursor') as HTMLElement | null
    const labelEl = hostA.querySelector('.cm-collab-label') as HTMLElement | null
    const selectionEl = hostA.querySelector('.cm-collab-selection') as HTMLElement | null
    expect(cursorEl).not.toBeNull()
    expect(labelEl?.textContent).toBe('Bob')
    expect(selectionEl).not.toBeNull()
    expect(echoGuardA).toBeLessThan(10)
    expect(echoGuardB).toBeLessThan(10)
  })
})

describe('collab markdown helpers', () => {
  it('converts websocket URL to HTTP base URL safely', () => {
    expect(wsUrlToHttpBase('ws://127.0.0.1:8761/ws')).toBe('http://127.0.0.1:8761')
    expect(wsUrlToHttpBase('wss://hub.example.com/collab/ws/')).toBe('https://hub.example.com/collab')
  })

  it('preserves CRLF and frontmatter identity when reconstructing Markdown', () => {
    const crlfDisk = '---\r\n_id: 01CRLF\r\nstatus: 草稿\r\n---\r\n第一行\r\n'
    const parsed = parseMarkdownForCollabSeed(crlfDisk)
    expect(parsed.properties).toEqual({ _id: '01CRLF', status: '草稿' })
    expect(parsed.body).toBe('第一行\n')

    const doc = new YjsCollabDoc('doc:01CRLF', { persistOffline: false })
    doc.transact(tx => tx.applyTextOps([{ type: 'insert', pos: 0, text: '新正文\n' }]), 'remote-peer')

    // Preserves existing frontmatter when yprops hasn't been populated yet.
    expect(buildDiskMarkdownFromCollab(doc, crlfDisk, { preserveEmptyProps: true })).toBe(
      '---\r\n_id: 01CRLF\r\nstatus: 草稿\r\n---\r\n新正文\r\n',
    )

    doc.transact(tx => {
      tx.setProperty('_id', '01CRLF')
      tx.setProperty('status', '已发布')
    }, 'remote-peer')
    expect(buildDiskMarkdownFromCollab(doc, crlfDisk)).toBe(
      '---\r\n_id: 01CRLF\r\nstatus: 已发布\r\n---\r\n新正文\r\n',
    )
    doc.destroy()
  })
})

describe('useProjectCollab', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('stays disabled and makes zero ticket requests for unbound projects', async () => {
    mockedFetchBinding.mockResolvedValueOnce({
      bound: false,
      binding: null,
      status: 'local-only',
    })

    const { result } = renderHook(() =>
      useProjectCollab({
        owner: 'default',
        projectId: 'p1',
        filePath: '/tmp/notes/a.md',
        docId: '01DOC',
        active: true,
        enabled: true,
        engine: null,
        readCurrentText: () => '# Hi',
      }),
    )

    await waitFor(() => expect(mockedFetchBinding).toHaveBeenCalledWith('default', 'p1'))
    await flushMicrotasks()
    expect(mockedMintTicket).not.toHaveBeenCalled()
    expect(result.current.active).toBe(false)
    expect(result.current.status).toBe('disabled')
    expect(result.current.readOnly).toBe(false)
  })

  it('marks readOnly true for readonly tickets and cleans up on unmount', async () => {
    mockedFetchBinding.mockResolvedValueOnce({
      bound: true,
      binding: {
        version: 1,
        endpoint: 'http://127.0.0.1:8760',
        hub_id: 'hub_1',
        project_id: 'prj_1',
        collab_enabled: true,
        sync_mode: 'auto',
        ignore: [],
      },
      status: 'ready',
      session: { loggedIn: true, endpoint: 'http://127.0.0.1:8760', user: { user_id: 'u1', username: 'viewer' } },
    })
    mockedMintTicket.mockResolvedValueOnce({
      ticket: 'tok-read',
      ws_url: 'ws://127.0.0.1:8761/ws',
      hub_id: 'hub_1',
      project_id: 'prj_1',
      room_id: 'prj_1:doc:01READ',
      mode: 'read',
      role: 'viewer',
      expires_at: Math.floor(Date.now() / 1000) + 60,
      endpoint: 'http://127.0.0.1:8760',
    })

    const connectSpy = vi.spyOn(YjsCollabDoc.prototype, 'connectRemote').mockResolvedValueOnce(
      {} as never,
    )
    const seedSpy = vi.spyOn(YjsCollabDoc.prototype, 'seedIfEmpty').mockResolvedValueOnce('skipped')

    const { result, unmount } = renderHook(() =>
      useProjectCollab({
        owner: 'default',
        projectId: 'p1',
        filePath: '/tmp/notes/read.md',
        docId: '01READ',
        active: true,
        enabled: true,
        engine: null,
        readCurrentText: () => '# Read',
      }),
    )

    await waitFor(() => expect(result.current.active).toBe(true))
    expect(result.current.readOnly).toBe(true)
    expect(result.current.roomId).toBe('prj_1:doc:01READ')
    expect(result.current.role).toBe('viewer')
    expect(result.current.userName).toBe('viewer')
    expect(connectSpy).toHaveBeenCalledTimes(1)
    expect(seedSpy).toHaveBeenCalledTimes(1)

    unmount()
    connectSpy.mockRestore()
    seedSpy.mockRestore()
  })

  it('degrades gracefully without losing text when auth fails or ticket minting errors', async () => {
    mockedFetchBinding.mockResolvedValueOnce({
      bound: true,
      binding: {
        version: 1,
        endpoint: 'http://127.0.0.1:8760',
        hub_id: 'hub_1',
        project_id: 'prj_1',
        collab_enabled: true,
        sync_mode: 'auto',
        ignore: [],
      },
      status: 'ready',
    })
    mockedMintTicket.mockRejectedValueOnce(new Error('HTTP 401 unauthorized'))

    let diskText = '# My local unsaved draft\n'
    const fakeEngine = {
      getState: () => ({ status: 'saved', text: diskText }),
      canReplace: () => true,
      replace: (next: string) => { diskText = next },
      subscribe: () => () => undefined,
    } as unknown as LiveFileSync

    const { result } = renderHook(() =>
      useProjectCollab({
        owner: 'default',
        projectId: 'p1',
        filePath: '/tmp/notes/local.md',
        docId: '01LOCAL',
        active: true,
        enabled: true,
        engine: fakeEngine,
        readCurrentText: () => diskText,
      }),
    )

    await waitFor(() => expect(mockedMintTicket).toHaveBeenCalledTimes(1))
    await flushMicrotasks()
    expect(result.current.active).toBe(false)
    expect(result.current.readOnly).toBe(false)
    expect(diskText).toBe('# My local unsaved draft\n')

    // Also test connectRemote auth failure path on an active doc.
    mockedFetchBinding.mockResolvedValueOnce({
      bound: true,
      binding: {
        version: 1,
        endpoint: 'http://127.0.0.1:8760',
        hub_id: 'hub_1',
        project_id: 'prj_1',
        collab_enabled: true,
        sync_mode: 'auto',
        ignore: [],
      },
      status: 'ready',
    })
    mockedMintTicket.mockResolvedValueOnce({
      ticket: 'tok-expired',
      ws_url: 'ws://127.0.0.1:8761/ws',
      hub_id: 'hub_1',
      project_id: 'prj_1',
      room_id: 'prj_1:doc:01AUTH',
      mode: 'read',
      role: 'viewer',
      expires_at: Math.floor(Date.now() / 1000) + 60,
      endpoint: 'http://127.0.0.1:8760',
    })
    const connectFailSpy = vi.spyOn(YjsCollabDoc.prototype, 'connectRemote').mockRejectedValueOnce(new Error('auth failed'))

    const second = renderHook(() =>
      useProjectCollab({
        owner: 'default',
        projectId: 'p1',
        filePath: '/tmp/notes/auth.md',
        docId: '01AUTH',
        active: true,
        enabled: true,
        engine: fakeEngine,
        readCurrentText: () => diskText,
      }),
    )
    await waitFor(() => expect(second.result.current.status).toBe('offline'))
    expect(second.result.current.readOnly).toBe(false)
    expect(diskText).toBe('# My local unsaved draft\n')
    act(() => { second.unmount() })
    connectFailSpy.mockRestore()
  })
})
