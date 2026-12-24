import { ChevronRight, LoaderCircle, Square, X } from 'lucide-react'
import { useState } from 'react'
import type { BackgroundProcess, LiveWorkRosterEntry } from '../../domain/types'
import type { ChatBackgroundWork } from '../../app/hooks/useBackgroundWork'
import './composer-controls.css'

function firstLine(text: string): string {
  return text.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? '后台进程'
}

function backgroundHeaderLabel(processes: BackgroundProcess[]): string {
  const running = processes.filter(item => item.status === 'running').length
  const failed = processes.filter(item => item.status === 'failed').length
  if (running > 0) {
    const tail = failed > 0 ? ` · ${failed} 个失败` : ''
    return `${running} 个后台任务运行中${tail}`
  }
  if (failed > 0) return `后台任务 · ${failed} 个失败`
  return `后台任务 · ${processes.length} 个已完成`
}

function formatUptime(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return ''
  const total = Math.floor(seconds)
  if (total < 60) return `${total} 秒`
  const mins = Math.floor(total / 60)
  const rem = total % 60
  return rem ? `${mins} 分 ${rem} 秒` : `${mins} 分`
}

function ProcessRow({
  item,
  killing,
  onStop,
  onDismiss,
}: {
  item: BackgroundProcess
  killing: boolean
  onStop: (id: string) => Promise<void>
  onDismiss: (id: string) => void
}) {
  const [outputOpen, setOutputOpen] = useState(false)
  const title = firstLine(item.command)
  const running = item.status === 'running'
  const failed = item.status === 'failed'
  const hasOutput = Boolean(item.outputTail?.trim())
  const uptime = running ? formatUptime(item.uptimeSeconds) : ''

  return <li className={`status-stack-row${failed ? ' is-failed' : ''}`} data-process-id={item.id}>
    <div className="status-stack-row-main">
      {running
        ? <button
            type="button"
            className="status-stack-action"
            aria-label={`停止后台任务：${title}`}
            title="停止后台任务"
            disabled={killing}
            onClick={() => void onStop(item.id)}
          >
            {killing ? <LoaderCircle size={12} className="hl-chat-spinner" aria-hidden="true" /> : <Square size={10} fill="currentColor" aria-hidden="true" />}
          </button>
        : <button
            type="button"
            className="status-stack-action"
            aria-label={`移除记录：${title}`}
            title="移除记录"
            onClick={() => onDismiss(item.id)}
          >
            <X size={12} aria-hidden="true" />
          </button>}
      <span className="status-stack-glyph" aria-hidden="true">
        {running
          ? <LoaderCircle size={12} className="hl-chat-spinner" />
          : <span className={`status-stack-dot ${failed ? 'is-failed' : 'is-done'}`} />}
      </span>
      <button
        type="button"
        className="status-stack-title"
        title={item.command || title}
        aria-expanded={hasOutput ? outputOpen : undefined}
        disabled={!hasOutput}
        onClick={() => { if (hasOutput) setOutputOpen(open => !open) }}
      >
        <span>{title}</span>
      </button>
      <span className="status-stack-meta">
        {failed && typeof item.exitCode === 'number' && <span className="status-stack-exit">退出码 {item.exitCode}</span>}
        {running && uptime && <span className="status-stack-uptime">{uptime}</span>}
        {hasOutput && (
          <button
            type="button"
            className="status-stack-output-toggle"
            aria-expanded={outputOpen}
            onClick={() => setOutputOpen(open => !open)}
          >
            {outputOpen ? '收起输出' : '输出'}
          </button>
        )}
      </span>
    </div>
    {outputOpen && item.outputTail && <pre className="status-stack-output">{item.outputTail}</pre>}
  </li>
}

function SubagentRow({ task }: { task: LiveWorkRosterEntry['tasks'][number] }) {
  const label = firstLine(task.goal || '子代理任务')
  const statusLabel = task.status === 'queued' ? '排队中' : '运行中'
  return <li className="status-stack-row" data-subagent-id={task.subagentId}>
    <div className="status-stack-row-main">
      <span className="status-stack-action-spacer" aria-hidden="true" />
      <span className="status-stack-glyph" aria-hidden="true">
        <LoaderCircle size={12} className="hl-chat-spinner" />
      </span>
      <span className="status-stack-title status-stack-title-static" title={task.goal || label}>
        <span>{label}</span>
      </span>
      <span className="status-stack-meta">
        <span className="status-stack-uptime">{statusLabel}</span>
      </span>
    </div>
  </li>
}

/**
 * Official-Desktop-style collapsible status stack anchored directly above the composer.
 * Surfaces running/settled background processes (`process.list`) and active subagents (`subagent.roster`).
 */
export function ComposerStatusStack({ backgroundWork }: { backgroundWork?: ChatBackgroundWork }) {
  const [processesOpen, setProcessesOpen] = useState(false)
  const [subagentsOpen, setSubagentsOpen] = useState(false)
  if (!backgroundWork) return null
  const { processes, placeholderBackgroundCount = 0, subagents, killingIds, error, onStop, onDismiss } = backgroundWork
  if (!processes.length && placeholderBackgroundCount <= 0 && !subagents.length && !error) return null

  const runningProcesses = processes.filter(item => item.status === 'running')
  const showProcessSection = processes.length > 0 || placeholderBackgroundCount > 0
  const headerText = processes.length > 0
    ? backgroundHeaderLabel(processes)
    : `${placeholderBackgroundCount} 个后台任务运行中`
  const previewCommand = runningProcesses.length ? firstLine(runningProcesses[0].command) : ''
  const previewSubagent = subagents.length ? firstLine(subagents[0].goal || '子代理任务') : ''

  return <section className="composer-status-stack" aria-label="后台运行状态" data-slot="composer-status-stack">
    {showProcessSection && (
      <div className="status-stack-section">
        {processes.length > 0 ? (
          <button
            type="button"
            className="status-stack-trigger"
            aria-expanded={processesOpen}
            onClick={() => setProcessesOpen(open => !open)}
          >
            <ChevronRight size={13} className={`status-stack-caret${processesOpen ? ' is-open' : ''}`} aria-hidden="true" />
            <span className="status-stack-glyph" aria-hidden="true">
              {runningProcesses.length > 0
                ? <LoaderCircle size={12} className="hl-chat-spinner" />
                : <span className={`status-stack-dot ${processes.some(item => item.status === 'failed') ? 'is-failed' : 'is-done'}`} />}
            </span>
            <span className="status-stack-label">{headerText}</span>
          </button>
        ) : (
          <div className="status-stack-trigger status-stack-trigger-static" role="status">
            <span className="status-stack-glyph" aria-hidden="true">
              <LoaderCircle size={12} className="hl-chat-spinner" />
            </span>
            <span className="status-stack-label">{headerText}</span>
          </div>
        )}
        {processes.length > 0 && !processesOpen && previewCommand && (
          <div className="status-stack-preview" title={runningProcesses[0].command}>{previewCommand}</div>
        )}
        {processes.length > 0 && processesOpen && (
          <ul className="status-stack-list">
            {processes.map(item => (
              <ProcessRow
                key={item.id}
                item={item}
                killing={killingIds.includes(item.id)}
                onStop={onStop}
                onDismiss={onDismiss}
              />
            ))}
          </ul>
        )}
      </div>
    )}
    {subagents.length > 0 && (
      <div className="status-stack-section">
        <button
          type="button"
          className="status-stack-trigger"
          aria-expanded={subagentsOpen}
          onClick={() => setSubagentsOpen(open => !open)}
        >
          <ChevronRight size={13} className={`status-stack-caret${subagentsOpen ? ' is-open' : ''}`} aria-hidden="true" />
          <span className="status-stack-glyph" aria-hidden="true">
            <LoaderCircle size={12} className="hl-chat-spinner" />
          </span>
          <span className="status-stack-label">{`${subagents.length} 个子代理运行中`}</span>
        </button>
        {!subagentsOpen && previewSubagent && (
          <div className="status-stack-preview" title={subagents[0].goal}>{previewSubagent}</div>
        )}
        {subagentsOpen && (
          <ul className="status-stack-list">
            {subagents.map(task => <SubagentRow key={task.subagentId} task={task} />)}
          </ul>
        )}
      </div>
    )}
    {error && <p className="status-stack-error" role="alert">{error}</p>}
  </section>
}
