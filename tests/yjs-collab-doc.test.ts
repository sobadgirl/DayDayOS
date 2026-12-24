import { describe, expect, it, vi } from 'vitest'
import { CollabRoomBridge } from '../src/features/collab/collab-protocol'
import { YjsCollabDoc, type CollabAwarenessLike } from '../src/features/collab/yjs-collab-doc'

function createMemoryAwarenessPair(): [CollabAwarenessLike & { bindClient(id: number): void }, CollabAwarenessLike & { bindClient(id: number): void }] {
  const states = new Map<number, Record<string, unknown>>()
  const listeners = new Set<(...args: unknown[]) => void>()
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
        const current = states.get(clientID) ?? {}
        states.set(clientID, { ...current, [field]: value })
        emit()
      },
      getStates: () => states,
      on: (_event: 'change' | 'update', listener: (...args: unknown[]) => void) => { listeners.add(listener) },
      off: (_event: 'change' | 'update', listener: (...args: unknown[]) => void) => { listeners.delete(listener) },
    }
  }
  return [make(), make()]
}

describe('YjsCollabDoc', () => {
  it('merges concurrent Y.js body and property edits between two offline peers', () => {
    const a = new YjsCollabDoc('doc:01YJS', {
      persistOffline: false,
      initial: { body: '标题\n', properties: { _id: '01YJS', status: '草稿' } },
    })
    const b = new YjsCollabDoc('doc:01YJS', { persistOffline: false })
    b.applyYjsUpdate(a.encodeYjsUpdate())

    const svA = a.encodeYjsStateVector()
    const svB = b.encodeYjsStateVector()

    // Concurrent edits while offline.
    a.transact(tx => {
      tx.setProperty('status', '进行中')
      tx.applyTextOps([{ type: 'insert', pos: a.getBody().length, text: 'Alice 行\n' }])
    }, 'local')

    b.transact(tx => {
      tx.setProperty('owner', 'bob')
      tx.applyTextOps([{ type: 'insert', pos: b.getBody().length, text: 'Bob 行\n' }])
    }, 'local')

    const deltaFromA = a.encodeYjsUpdate(svB)
    const deltaFromB = b.encodeYjsUpdate(svA)
    a.applyYjsUpdate(deltaFromB)
    b.applyYjsUpdate(deltaFromA)

    expect(a.getBody()).toBe(b.getBody())
    expect(a.getBody()).toContain('Alice 行')
    expect(a.getBody()).toContain('Bob 行')
    expect(a.getProperties()).toEqual({ _id: '01YJS', status: '进行中', owner: 'bob' })
    expect(b.getProperties()).toEqual(a.getProperties())

    a.destroy()
    b.destroy()
  })

  it('isolates undo stacks per origin so undoing local keeps AI edits', () => {
    const doc = new YjsCollabDoc('doc:01UNDO', {
      persistOffline: false,
      initial: { body: '起点\n', properties: { _id: '01UNDO' } },
    })

    doc.transact(tx => {
      tx.applyTextOps([{ type: 'insert', pos: doc.getBody().length, text: '人工草稿\n' }])
    }, 'local')

    doc.transact(tx => {
      tx.applyTextOps([{ type: 'insert', pos: doc.getBody().length, text: 'AI 补全\n' }])
    }, 'agent:writer')

    expect(doc.undoOrigin('local')).toBe(true)
    expect(doc.getBody()).not.toContain('人工草稿')
    expect(doc.getBody()).toContain('AI 补全')

    doc.destroy()
  })

  it('plugs cleanly into CollabRoomBridge with echo guard and structured disk merge', async () => {
    const initialText = '---\n_id: 01BRIDGE\nstatus: 草稿\n---\n第一段\n'
    const adapter = new YjsCollabDoc('doc:01BRIDGE', {
      persistOffline: false,
      initial: {
        properties: { _id: '_id: 01BRIDGE\n', status: 'status: 草稿\n' },
        body: '第一段\n',
      },
    })
    const bridge = new CollabRoomBridge({
      docId: '01BRIDGE',
      path: 'notes/demo.md',
      initialText,
      adapter,
    })

    // Local edit + AI frontmatter patch.
    bridge.applyLocalBodyEdit('第一段（已润色）\n')
    expect(bridge.applyAgentPatch('assistant', [{ op: 'set_prop', key: 'owner', value: 'alice' }])).toEqual({ ok: true, applied: 1 })

    let diskSnapshot = ''
    await bridge.flushToDisk(async text => { diskSnapshot = text })
    expect(bridge.ingestExternalDisk(diskSnapshot)).toEqual({ status: 'ignored-echo' })

    // External software changes status property on disk while local doc has unsaved edit.
    bridge.applyLocalBodyEdit('第一段（已润色）\n第二段\n')
    const externalDisk = '---\n_id: 01BRIDGE\nstatus: 已发布\nowner: alice\n---\n第一段（已润色）\n'
    const merged = bridge.ingestExternalDisk(externalDisk)
    expect(merged.status).toBe('merged')
    expect(bridge.toMarkdown()).toContain('status: 已发布')
    expect(bridge.toMarkdown()).toContain('第二段')

    adapter.destroy()
  })

  it('tracks awareness peers with relative cursors and notifies observers', () => {
    const [awA, awB] = createMemoryAwarenessPair()
    const docA = new YjsCollabDoc('doc:01PEER', { persistOffline: false, awareness: awA, initial: { body: '你好世界\n' } })
    const docB = new YjsCollabDoc('doc:01PEER', { persistOffline: false, awareness: awB })
    awA.bindClient(docA.ydoc.clientID)
    awB.bindClient(docB.ydoc.clientID)
    docB.applyYjsUpdate(docA.encodeYjsUpdate())

    const seen: number[] = []
    const off = docA.observePeers(peers => { seen.push(peers.length) })

    docB.setLocalAwareness({ name: 'Bob', color: '#059669' }, { anchor: 2, head: 4 })
    expect(docA.getPeers()).toEqual([
      { clientId: docB.ydoc.clientID, name: 'Bob', color: '#059669', cursor: { anchor: 2, head: 4 } },
    ])
    expect(seen.at(-1)).toBe(1)

    // Prepend text on A and sync to B: relative position shifts Bob's cursor forward by 3.
    docA.transact(tx => tx.applyTextOps([{ type: 'insert', pos: 0, text: '开头：' }]), 'local')
    docB.applyYjsUpdate(docA.encodeYjsUpdate())
    expect(docA.getPeers()[0]?.cursor).toEqual({ anchor: 5, head: 7 })

    // Clearing local cursor sets cursor to null.
    docB.setLocalAwareness({ name: 'Bob', color: '#059669' }, null)
    expect(docA.getPeers()[0]?.cursor).toBeNull()

    off()
    docA.destroy()
    docB.destroy()
  })

  it('fires observeYjsChanges once per compound transaction including Y.applyUpdate', () => {
    const a = new YjsCollabDoc('doc:01OBS', { persistOffline: false })
    const b = new YjsCollabDoc('doc:01OBS', { persistOffline: false })
    const originsA: unknown[] = []
    const originsB: unknown[] = []
    const offA = a.observeYjsChanges(origin => originsA.push(origin))
    const offB = b.observeYjsChanges(origin => originsB.push(origin))

    a.transact(tx => {
      tx.setProperty('status', '草稿')
      tx.applyTextOps([{ type: 'insert', pos: 0, text: '正文' }])
    }, 'local')
    expect(originsA).toEqual(['local'])

    b.applyYjsUpdate(a.encodeYjsUpdate(), 'remote-peer')
    expect(originsB).toEqual(['remote-peer'])
    expect(b.getBody()).toBe('正文')
    expect(b.getProperty('status')).toBe('草稿')

    offA()
    offB()
    a.destroy()
    b.destroy()
  })

  it('only seeds empty room after sync completes and authorized mode is write', async () => {
    const doc = new YjsCollabDoc('doc:01SEED', { persistOffline: false })

    // Never seeds while offline / before initial sync.
    expect(await doc.seedIfEmpty({ body: '本地内容', properties: { _id: '01SEED' } })).toBe('skipped')
    expect(doc.getBody()).toBe('')

    // Simulate an authenticated read-only synced session.
    const internal = doc as unknown as { _synced: boolean; _authorizedMode: 'read' | 'write' | null }
    internal._synced = true
    internal._authorizedMode = 'read'
    expect(await doc.seedIfEmpty({ body: '本地内容' })).toBe('skipped')
    expect(doc.getBody()).toBe('')

    // Write mode with empty room calls seedRemote first, then falls back cleanly to local seed.
    internal._authorizedMode = 'write'
    const seedRemote = vi.fn(async () => 'fallback' as const)
    expect(await doc.seedIfEmpty({ body: '本地内容', properties: { _id: '01SEED' } }, { seedRemote })).toBe('seeded-local')
    expect(seedRemote).toHaveBeenCalledTimes(1)
    expect(doc.getBody()).toBe('本地内容')
    expect(doc.getProperty('_id')).toBe('01SEED')

    // Non-empty room is never overwritten.
    expect(await doc.seedIfEmpty({ body: '重复内容' })).toBe('not-empty')
    expect(doc.getBody()).toBe('本地内容')

    doc.destroy()
  })
})
