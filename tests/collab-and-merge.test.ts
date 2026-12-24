// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CollabRoomBridge, InMemoryCollabDoc, roomIdForDoc } from '../src/features/collab/collab-protocol'
import { EchoGuard, ShadowBaselineStore, contentHash } from '../src/features/live-file/shadow-store'
import { mergeStructuredMarkdown } from '../src/features/live-file/structured-merge'
import { LiveFileSync } from '../src/features/live-file/sync-engine'
import { applyTextOps, computeTextDiff } from '../src/features/live-file/text-diff'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

describe('Phase 2: shadow baseline, echo guard, text diff, structured merge', () => {
  it('computeTextDiff 与 applyTextOps 往返精确一致，且只产出最小差异操作', () => {
    const before = '第一行\n第二行\n第三行\n第四行\n'
    const after = '第一行\n第二行已改\n第三行\n第四行\n第五行\n'
    const ops = computeTextDiff(before, after)
    expect(ops.length).toBeGreaterThan(0)
    expect(applyTextOps(before, ops)).toBe(after)

    // 纯插入
    const inserted = computeTextDiff('abc', 'aXbc')
    expect(inserted).toEqual([{ type: 'insert', pos: 1, text: 'X' }])
    expect(applyTextOps('abc', inserted)).toBe('aXbc')

    // 相同文本零操作
    expect(computeTextDiff('same', 'same')).toEqual([])
  })

  it('EchoGuard 与 ShadowBaselineStore 支持过期、防回声与重命名迁移', () => {
    const guard = new EchoGuard(5000)
    const h = guard.recordText('doc:A', 'hello', 1000)
    expect(guard.isEcho('doc:A', h, 3000)).toBe(true)
    expect(guard.isEcho('doc:A', contentHash('other'), 3000)).toBe(false)
    expect(guard.isEcho('doc:A', h, 7000)).toBe(false)

    const shadows = new ShadowBaselineStore()
    shadows.set('doc:A', 'v1', 'A', 100)
    expect(shadows.get('doc:A')?.text).toBe('v1')
    shadows.move('doc:A', 'doc:B')
    expect(shadows.get('doc:A')).toBeUndefined()
    expect(shadows.get('doc:B')?.text).toBe('v1')
  })

  it('mergeStructuredMarkdown 对相邻 YAML 属性并发修改自动无感合并并保护 _id', () => {
    const base = '---\n_id: 01ABC\nstatus: 草稿\npriority: low\n---\n# 标题\n\n第一段\n\n第二段\n'
    const local = '---\n_id: 01ABC\nstatus: 进行中\npriority: low\n---\n# 标题\n\n第一段（本地改）\n\n第二段\n'
    const disk = '---\nstatus: 草稿\npriority: high\n---\n# 标题\n\n第一段\n\n第二段（外部改）\n'

    // 磁盘侧虽然误删了 _id 且改了相邻的 priority，仍应合并成功并保留 _id 与 status
    const outcome = mergeStructuredMarkdown(base, local, disk)
    expect(outcome.clean).toBe(true)
    if (outcome.clean) {
      expect(outcome.text).toContain('_id: 01ABC')
      expect(outcome.text).toContain('status: 进行中')
      expect(outcome.text).toContain('priority: high')
      expect(outcome.text).toContain('第一段（本地改）')
      expect(outcome.text).toContain('第二段（外部改）')
    }
  })

  it('mergeStructuredMarkdown 在同一 YAML 属性冲突时显式报冲突且不拼坏 YAML', () => {
    const base = '---\n_id: 01ABC\nstatus: 草稿\n---\n正文\n'
    const local = '---\n_id: 01ABC\nstatus: 进行中\n---\n正文\n'
    const disk = '---\n_id: 01ABC\nstatus: 已归档\n---\n正文\n'
    const outcome = mergeStructuredMarkdown(base, local, disk)
    expect(outcome.clean).toBe(false)
    if (!outcome.clean) {
      expect(outcome.frontmatterConflicts).toEqual(['status'])
      expect(outcome.mine).toContain('status: 进行中')
      expect(outcome.theirs).toContain('status: 已归档')
    }
  })

  it('LiveFileSync 开启 structured 模式后可无冲突合并不同属性与正文改动并维护 shadow', async () => {
    vi.useFakeTimers()
    try {
      const base = '---\n_id: 01SYNC\nstatus: 草稿\npriority: low\n---\n# 文档\n\n内容\n'
      const disk = { text: base }
      const shadows = new ShadowBaselineStore()
      const echoGuard = new EchoGuard()
      const sync = new LiveFileSync(base, {
        read: async () => ({ text: disk.text }),
        write: async text => { disk.text = text },
      }, { structured: true, shadow: shadows, shadowKey: 'doc:01SYNC', echoGuard })

      sync.edit('---\n_id: 01SYNC\nstatus: 完成\npriority: low\n---\n# 文档\n\n内容\n')
      disk.text = '---\n_id: 01SYNC\nstatus: 草稿\npriority: high\n---\n# 文档\n\n内容\n'
      await vi.advanceTimersByTimeAsync(900)
      await sync.idle()

      expect(sync.getState().status).toBe('saved')
      expect(disk.text).toContain('status: 完成')
      expect(disk.text).toContain('priority: high')
      expect(shadows.get('doc:01SYNC')?.text).toBe(disk.text)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Phase 1: Y.js-compatible collab protocol and room bridge', () => {
  it('roomIdForDoc 优先使用文档 _id，确保改名/移动不断房', () => {
    expect(roomIdForDoc('01ROOM123', '/work/旧名.md')).toBe('doc:01ROOM123')
    expect(roomIdForDoc('01ROOM123', '/work/子目录/新名.md')).toBe('doc:01ROOM123')
    expect(roomIdForDoc(undefined, '/work/README.md')).toBe('path:/work/README.md')
  })

  it('CollabRoomBridge 完整打通本地编辑、AI 补丁、防回声环与外部 diff3 合并', async () => {
    const initial = '---\n_id: 01BRIDGE\nstatus: 草稿\n---\n# 标题\n\n段落一\n\n段落二\n'
    const bridge = new CollabRoomBridge({ docId: '01BRIDGE', path: '/work/a.md', initialText: initial })
    const origins: string[] = []
    bridge.doc.observe(event => origins.push(event.origin))

    // 1. 本地编辑段落一
    bridge.applyLocalBodyEdit('# 标题\n\n段落一（人改）\n\n段落二\n')
    expect(origins.at(-1)).toBe('local')

    // 2. AI 通过结构化 patch 修改属性与段落二，不覆盖人改内容，且禁止改 _id
    expect(bridge.applyAgentPatch('assistant', [{ op: 'set_prop', key: '_id', value: 'bad' }]).ok).toBe(false)
    const patched = bridge.applyAgentPatch('assistant', [
      { op: 'set_prop', key: 'status', value: '待审核' },
      { op: 'replace_text', target: '段落二', replacement: '段落二（AI 改）' },
    ])
    expect(patched).toEqual({ ok: true, applied: 2 })
    expect(origins.at(-1)).toBe('agent:assistant')

    // 3. 单点刷盘后，相同内容再次从监听进入应被 EchoGuard 过滤
    let diskText = ''
    await bridge.flushToDisk(async text => { diskText = text })
    expect(diskText).toContain('段落一（人改）')
    expect(diskText).toContain('段落二（AI 改）')
    expect(diskText).toContain('status: 待审核')
    expect(bridge.ingestExternalDisk(diskText)).toEqual({ status: 'ignored-echo' })

    // 4. 外部软件与本地同时改不同地方 → 无冲突合并为 external-disk 事务
    bridge.applyLocalBodyEdit('# 标题\n\n段落一（人又改）\n\n段落二（AI 改）\n')
    const externalDisk = '---\n_id: 01BRIDGE\nstatus: 待审核\ntags: [外部]\n---\n# 标题\n\n段落一（人改）\n\n段落二（AI 改）\n'
    const merged = bridge.ingestExternalDisk(externalDisk)
    expect(merged.status).toBe('merged')
    expect(bridge.toMarkdown()).toContain('段落一（人又改）')
    expect(bridge.toMarkdown()).toContain('tags: [外部]')
    expect(origins.at(-1)).toBe('external-disk')

    // 5. 外部软件与本地同处冲突 → 显式返回冲突，不盲目覆写
    bridge.applyLocalBodyEdit('# 标题\n\n本地版本\n\n段落二（AI 改）\n')
    const conflictDisk = '---\n_id: 01BRIDGE\nstatus: 待审核\ntags: [外部]\n---\n# 标题\n\n外部版本\n\n段落二（AI 改）\n'
    const conflict = bridge.ingestExternalDisk(conflictDisk)
    expect(conflict.status).toBe('conflict')
  })

  it('InMemoryCollabDoc 支持双端离线增量向量同步与来源撤销', () => {
    const peerA = new InMemoryCollabDoc('doc:01SYNC', { body: 'hello\n' }, 'peerA')
    const peerB = new InMemoryCollabDoc('doc:01SYNC', { body: 'hello\n' }, 'peerB')

    peerA.transact(tx => {
      tx.applyTextOps([{ type: 'insert', pos: 6, text: 'from A\n' }])
      tx.setProperty('status', 'status: A\n')
    }, 'local')

    const updatesForB = peerA.getUpdatesSince(peerB.getStateVector())
    expect(updatesForB).toHaveLength(1)
    expect(peerB.applyRemoteUpdate(updatesForB[0])).toBe(true)
    expect(peerB.applyRemoteUpdate(updatesForB[0])).toBe(false) // 幂等
    expect(peerB.getBody()).toBe('hello\nfrom A\n')
    expect(peerB.getProperty('status')).toBe('status: A\n')

    // 撤销来源为 agent 的变更不影响无 AI 记录
    expect(peerA.undoOrigin('agent:bot')).toBe(false)
    expect(peerA.undoOrigin('local')).toBe(true)
    expect(peerA.getBody()).toBe('hello\n')
  })
})
