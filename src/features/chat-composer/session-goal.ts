import type { GoalSnapshot, SessionControlResult } from '../../../vendor/hermes-shared/src/gateway-contract.generated'
import type { ConversationController } from '../../app/hooks/useConversations'
import type { HermesLiteGateway } from '../../services/gateway/client'

export type GoalAction = 'goal.pause' | 'goal.resume' | 'goal.clear' | 'goal.unwait'
export type GoalView = {
  owner: Owner
  goal: GoalSnapshot
  pending?: GoalAction
  error?: string
  running: boolean
  onAction: (action: GoalAction) => Promise<void>
}

type Owner = { profile: string; storedId: string; runtimeId: string }
type Request = HermesLiteGateway['request']
export type SendGoal = ConversationController['send']

/** Missing or malformed data is distinct from an explicit clear. */
export function readGoal(payload: unknown): GoalSnapshot | null | undefined {
  const goal = (payload as Partial<SessionControlResult> | null)?.control?.goal
  if (goal === null) return null
  if (!goal || typeof goal.title !== 'string' || !['active', 'paused', 'done'].includes(goal.status)
    || !Number.isSafeInteger(goal.turns_used) || goal.turns_used < 0 || !Number.isSafeInteger(goal.max_turns)
    || (goal.paused_reason != null && typeof goal.paused_reason !== 'string')
    || (goal.last_reason != null && typeof goal.last_reason !== 'string')
    || (goal.wait_barrier != null && (typeof goal.wait_barrier !== 'object'
      || (goal.wait_barrier.reason != null && typeof goal.wait_barrier.reason !== 'string')))
    || !Array.isArray(goal.subgoals) || !goal.subgoals.every(item => typeof item === 'string')) return undefined
  return goal
}

/** A single live binding, replaced on reconnect or runtime change. No local goal persistence. */
export class SessionGoal {
  private revision = 0
  private pending?: GoalAction
  private goal?: GoalSnapshot
  private error?: string
  private running = false

  constructor(
    readonly owner: Owner,
    private readonly request: Request,
    private readonly send: SendGoal,
    private readonly publish: (view?: GoalView) => void,
  ) {}

  private show() {
    const goal = this.goal
    this.publish(goal && {
      owner: this.owner,
      goal,
      running: this.running,
      pending: this.pending,
      error: this.error,
      onAction: action => goal === this.goal ? this.act(action) : Promise.resolve(),
    })
  }

  setRunning(running: boolean) {
    if (this.running === running) return
    this.running = running
    if (this.goal) this.show()
  }

  unbind() {
    ++this.revision
    if (this.goal) this.publish()
    this.goal = undefined
  }

  update(payload: unknown) {
    const goal = readGoal(payload)
    if (goal === undefined) return
    ++this.revision
    this.goal = goal ?? undefined
    if (!this.pending) this.error = undefined
    this.show()
  }

  refresh = async () => {
    const revision = ++this.revision
    const { profile, runtimeId } = this.owner
    try {
      const response = await this.request('session.control.read', { profile, session_id: runtimeId })
      if (this.revision === revision) this.update(response)
    } catch {
      // Session controls are optional on older gateways. Keep the last confirmed state.
    }
  }

  private act = async (action: GoalAction) => {
    const goal = this.goal
    if (!goal || this.pending || (this.running && (action === 'goal.resume' || action === 'goal.unwait'))) return
    if (action === 'goal.resume' && goal.status !== 'paused') return
    if (action === 'goal.unwait' && !goal.wait_barrier) return
    if (action === 'goal.pause' && goal.status !== 'active') return
    this.pending = action
    this.error = undefined
    this.show()
    const { profile, runtimeId, storedId } = this.owner
    const revision = ++this.revision
    try {
      const response = await this.request<SessionControlResult>('session.control', { profile, session_id: runtimeId, action })
      if (!this.goal) return
      // An event may have arrived before the receipt. Never roll its snapshot back.
      if (this.revision === revision) {
        if (readGoal(response) === undefined) throw new Error('目标状态未确认，请使用 /goal status 核对。')
        this.update(response)
      }
      const dispatch = response.dispatch
      if (dispatch?.type === 'send' && (typeof dispatch.message !== 'string' || !dispatch.message.trim())) {
        throw new Error('未收到继续目标所需的消息，请使用 /goal status 核对。')
      }
      if (dispatch?.type === 'send' && dispatch.message && this.goal?.status === 'active'
        && this.goal.created_at === goal.created_at && this.goal.title === goal.title) {
        await this.send(profile, storedId, dispatch.message, {
          displayText: dispatch.display?.trim() || '/goal resume',
          ...(response.goal_resume ? { goalResume: response.goal_resume } : {}),
        })
      } else if (dispatch?.type !== 'exec' && dispatch?.type !== 'send') {
        throw new Error('未收到有效的目标操作结果，请使用 /goal status 核对。')
      }
    } catch (cause) {
      if (this.goal) {
        this.error = cause instanceof Error ? cause.message : '目标操作未确认，请使用 /goal status 核对。'
      }
    } finally {
      this.pending = undefined
      if (this.goal) this.show()
    }
  }
}
