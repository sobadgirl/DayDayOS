import { describe, expect, it, vi } from 'vitest'
import type { ConnectionState, GatewayEvent } from '@hermes/shared'
import { BackgroundWorkController } from '../src/app/hooks/useBackgroundWork'
import type { BackgroundProcess, LiveWorkRosterEntry } from '../src/domain/types'
import type { ConversationThread } from '../src/app/hooks/useConversations'

function makeGateway() {
  const eventListeners = new Set<(event: GatewayEvent) => void>()
  const stateListeners = new Set<(state: ConnectionState) => void>()
  return {
    onEvent: (handler: (event: GatewayEvent) => void) => {
      eventListeners.add(handler)
      return () => { eventListeners.delete(handler) }
    },
    onState: (handler: (state: ConnectionState) => void) => {
      stateListeners.add(handler)
      return () => { stateListeners.delete(handler) }
    },
    emitEvent: (event: GatewayEvent) => {
      for (const listener of eventListeners) listener(event)
    },
    emitState: (state: ConnectionState) => {
      for (const listener of stateListeners) listener(state)
    },
  }
}

function makeThread(profile: string, storedId: string, runtimeSessionId: string): ConversationThread {
  return { profile, storedId, runtimeSessionId, messages: [], loading: false, ready: true, running: false, error: '' }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('BackgroundWorkController', () => {
  it('loads process.list when a thread binds and refreshes on silent terminal background starts', async () => {
    const gateway = makeGateway()
    const proc: BackgroundProcess = { id: 'proc_1', command: 'claude -p "..." > out.json', status: 'running', pid: 83610 }
    const listProcesses = vi.fn<() => Promise<BackgroundProcess[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([proc])
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster: vi.fn(async () => []) },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({ 'assistant:s1': makeThread('assistant', 's1', 'rt1') })
    await flush()
    expect(listProcesses).toHaveBeenCalledTimes(1)
    expect(listProcesses).toHaveBeenLastCalledWith('assistant', 'rt1')
    expect(controller.hasRunning('assistant:s1')).toBe(false)

    gateway.emitEvent({
      type: 'tool.complete',
      profile: 'assistant',
      session_id: 'rt1',
      payload: {
        name: 'terminal',
        result_text: '{"output":"Background process started","session_id":"proc_1","pid":83610}',
      },
    })
    await flush()
    expect(listProcesses).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes).toEqual([proc])
    expect(controller.hasRunning('assistant:s1')).toBe(true)
    stop()
  })

  it('appends live output chunks capped at 4000 chars and probes unlisted processes with cooldown', async () => {
    const gateway = makeGateway()
    const listProcesses = vi.fn(async () => [{ id: 'proc_1', command: 'npm run build', status: 'running' as const, outputTail: 'start\n' }])
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster: vi.fn(async () => []) },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({ 'assistant:s1': makeThread('assistant', 's1', 'rt1') })
    await flush()
    expect(listProcesses).toHaveBeenCalledTimes(1)

    gateway.emitEvent({
      type: 'agent.terminal.output',
      profile: 'assistant',
      session_id: 'rt1',
      payload: { process_id: 'proc_1', chunk: 'line2\n' },
    })
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes[0].outputTail).toBe('start\nline2\n')

    gateway.emitEvent({
      type: 'agent.terminal.output',
      profile: 'assistant',
      session_id: 'rt1',
      payload: { process_id: 'proc_1', chunk: 'x'.repeat(4500) },
    })
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes[0].outputTail?.length).toBe(4000)

    // Unlisted process triggers a coalesced probe once per cooldown window.
    gateway.emitEvent({ type: 'agent.terminal.output', profile: 'assistant', session_id: 'rt1', payload: { process_id: 'proc_2', chunk: 'hi' } })
    gateway.emitEvent({ type: 'agent.terminal.output', profile: 'assistant', session_id: 'rt1', payload: { process_id: 'proc_2', chunk: 'there' } })
    await flush()
    expect(listProcesses).toHaveBeenCalledTimes(2)
    stop()
  })

  it('refreshes on terminal.close and flips status to failed/done in place', async () => {
    const gateway = makeGateway()
    const listProcesses = vi.fn<() => Promise<BackgroundProcess[]>>()
      .mockResolvedValueOnce([{ id: 'proc_a', command: 'job a', status: 'running' }, { id: 'proc_b', command: 'job b', status: 'running' }])
      .mockResolvedValueOnce([{ id: 'proc_a', command: 'job a', status: 'failed', exitCode: 1, outputTail: 'boom' }, { id: 'proc_b', command: 'job b', status: 'running' }])
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster: vi.fn(async () => []) },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({ 'assistant:s1': makeThread('assistant', 's1', 'rt1') })
    await flush()

    gateway.emitEvent({ type: 'terminal.close', profile: 'assistant', session_id: 'rt1', payload: { process_id: 'proc_a' } })
    await flush()
    const rows = controller.getSnapshot().sessions['assistant:s1']?.processes ?? []
    expect(rows.map(row => [row.id, row.status, row.exitCode])).toEqual([
      ['proc_a', 'failed', 1],
      ['proc_b', 'running', undefined],
    ])
    stop()
  })

  it('keeps a process row visible with an error when process.kill fails, and removes it only once confirmed', async () => {
    const gateway = makeGateway()
    const killProcess = vi.fn()
      .mockResolvedValueOnce({ status: 'error', error: 'permission denied' })
      .mockResolvedValueOnce({ status: 'killed' })
    const controller = new BackgroundWorkController(
      {
        listProcesses: vi.fn(async () => [{ id: 'proc_1', command: 'sleep 999', status: 'running' as const }]),
        killProcess,
        liveWorkRoster: vi.fn(async () => []),
      },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({ 'assistant:s1': makeThread('assistant', 's1', 'rt1') })
    await flush()

    await controller.stopProcess('assistant', 's1', 'rt1', 'proc_1')
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes).toHaveLength(1)
    expect(controller.getSnapshot().sessions['assistant:s1']?.error).toContain('permission denied')
    expect(controller.getSnapshot().sessions['assistant:s1']?.killingIds).toEqual([])

    await controller.stopProcess('assistant', 's1', 'rt1', 'proc_1')
    expect(controller.getSnapshot().sessions['assistant:s1']).toBeUndefined()
    stop()
  })

  it('ignores dismissed processes across refreshes and garbage-collects them once backend drops them', async () => {
    const gateway = makeGateway()
    const done: BackgroundProcess = { id: 'proc_1', command: 'echo ok', status: 'done', exitCode: 0 }
    const listProcesses = vi.fn<() => Promise<BackgroundProcess[]>>()
      .mockResolvedValueOnce([done])
      .mockResolvedValueOnce([done])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([done])
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster: vi.fn(async () => []) },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({ 'assistant:s1': makeThread('assistant', 's1', 'rt1') })
    await flush()

    controller.dismissProcess('assistant', 's1', 'proc_1')
    expect(controller.getSnapshot().sessions['assistant:s1']).toBeUndefined()

    await controller.refreshProcesses('assistant', 's1', 'rt1')
    expect(controller.getSnapshot().sessions['assistant:s1']).toBeUndefined()

    await controller.refreshProcesses('assistant', 's1', 'rt1')
    await controller.refreshProcesses('assistant', 's1', 'rt1')
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes).toEqual([done])
    stop()
  })

  it('drops stale out-of-order process.list responses and isolates ambiguous unscoped events', async () => {
    const gateway = makeGateway()
    let resolveFirst!: (rows: BackgroundProcess[]) => void
    const first = new Promise<BackgroundProcess[]>(resolve => { resolveFirst = resolve })
    let assistantCalls = 0
    const listProcesses = vi.fn(async (profile: string) => {
      if (profile !== 'assistant') return []
      return ++assistantCalls === 1 ? first : [{ id: 'proc_new', command: 'new', status: 'running' as const }]
    })
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster: vi.fn(async () => []) },
      gateway,
    )
    const stop = controller.start()
    controller.syncThreads({
      'assistant:s1': makeThread('assistant', 's1', 'shared-rt'),
      'writer:s2': makeThread('writer', 's2', 'shared-rt'),
    })
    await controller.refreshProcesses('assistant', 's1', 'shared-rt')
    resolveFirst([{ id: 'proc_stale', command: 'stale', status: 'running' }])
    await flush()
    expect(controller.getSnapshot().sessions['assistant:s1']?.processes.map(row => row.id)).toEqual(['proc_new'])

    const callsBefore = listProcesses.mock.calls.length
    gateway.emitEvent({ type: 'terminal.close', session_id: 'shared-rt', payload: { process_id: 'proc_new' } })
    await flush()
    expect(listProcesses).toHaveBeenCalledTimes(callsBefore)

    gateway.emitState('closed')
    expect(controller.getSnapshot()).toEqual({ sessions: {}, roster: {} })
    stop()
  })

  it('hydrates subagent.roster, triggers process.list backstop for bound sessions, and clears entries when finished', async () => {
    const gateway = makeGateway()
    const rosterEntry: LiveWorkRosterEntry = {
      sessionId: 's1',
      subagents: 1,
      background: 1,
      tasks: [{ subagentId: 'sub_1', goal: '核对文档', status: 'running', startedAt: 100 }],
    }
    const listProcesses = vi.fn(async () => [{ id: 'proc_1', command: 'claude -p', status: 'running' as const }])
    const liveWorkRoster = vi.fn<() => Promise<LiveWorkRosterEntry[]>>()
      .mockResolvedValueOnce([rosterEntry])
      .mockResolvedValueOnce([])
    const controller = new BackgroundWorkController(
      { listProcesses, killProcess: vi.fn(async () => ({ status: 'killed' as const })), liveWorkRoster },
      gateway,
    )
    const stop = controller.start()
    await controller.refreshRoster(['assistant'])
    expect(controller.hasRunning('assistant:s1')).toBe(true)
    expect(controller.getSnapshot().roster['assistant:s1']?.tasks).toEqual(rosterEntry.tasks)

    await controller.refreshRoster(['assistant'])
    expect(controller.getSnapshot().roster['assistant:s1']).toBeUndefined()
    expect(controller.hasRunning('assistant:s1')).toBe(false)
    stop()
  })
})
