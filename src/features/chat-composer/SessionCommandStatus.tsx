import type { useSessionCommand } from './useSessionCommand'
import './session-command.css'

export function SessionCommandStatus({ command, hideNotice = false }: { command: ReturnType<typeof useSessionCommand>; hideNotice?: boolean }) {
  return <>
    {!hideNotice && command.notice && <p className="composer-command-notice" role="status">{command.notice}</p>}
    {command.busy && <p className="composer-command-notice" role="status">正在执行会话设置…</p>}
    {command.confirmation && <div className="session-command-status" role="group" aria-label="确认会话模型设置"><p>{command.confirmation}</p><div><button type="button" disabled={command.busy} onClick={() => void command.confirm()}>确认切换模型</button><button type="button" disabled={command.busy} onClick={command.cancel}>取消切换</button></div></div>}
    {command.error && <div className="session-command-status"><p role="alert">{command.error}</p><button type="button" disabled={command.busy} onClick={() => void command.retry()}>重试会话设置</button></div>}
  </>
}
