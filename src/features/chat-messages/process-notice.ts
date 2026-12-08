import { stripAnsi } from '@hermes/shared'

export type ProcessResult = {
  command: string
  status: string
  /** Non-zero exit, termination, or a failure count printed in the output. */
  attention: boolean
  output: string
  /** The last lines, where tools print their verdict. */
  tail: string
}

const ENTRY_RE = /^\[IMPORTANT: Background process (\S+) (.+?)\.?\n/
// Terminal plumbing and the model-facing provenance footer mean nothing to a reader.
const NOISE_RE = /^.*__HERMES_[A-Z]+_[0-9a-f]+__.*$\n?|\[INTERNAL NOTIFICATION — [^\]]*\]/gm
const FAILURES_RE = /\b[1-9]\d* (?:failed|failing|errors?)\b/i
// Lines that state an outcome; shown ahead of whatever merely happened to be printed last.
const VERDICT_RE = /\b\d+ (?:passed|failed)\b|\bbuilt in\b|\b(?:error|failed)\b|[✓✗✖]/i
const summary = (output: string) => {
  const lines = output.split('\n').filter(line => line.trim())
  const verdicts = lines.filter(line => VERDICT_RE.test(line))
  return (verdicts.length ? verdicts : lines).slice(-4).map(line => line.trim()).join('\n')
}

function status(head: string): { status: string; failed: boolean } {
  if (head.startsWith('matched watch pattern')) return { status: '输出匹配了监听条件', failed: false }
  const code = /\(exit code (-?\d+|\?)/.exec(head)?.[1]
  const known = code !== undefined && code !== '?'
  if (head.startsWith('terminated')) return { status: '已被终止', failed: true }
  return { status: known ? code === '0' ? '退出码 0' : `失败 · 退出码 ${code}` : '已结束', failed: known && code !== '0' }
}

/** One entry per process in Hermes' `[IMPORTANT: Background process …]` text; empty when it is not that. */
export function parseProcessNotice(text: string): ProcessResult[] {
  const clean = stripAnsi(text).replace(/\r\n?/g, '\n').replace(NOISE_RE, '')
  return clean.split(/^(?=\[IMPORTANT: Background process )/m).flatMap(block => {
    const entry = ENTRY_RE.exec(block)
    if (!entry) return []
    const body = block.slice(entry[0].length).trimEnd().replace(/\]$/, '')
    const parts = /(?:^|\n)Command: ([\s\S]*?)\n(?:Output|Matched output):\n?([\s\S]*)$/.exec(body)
    if (!parts) return []
    const output = parts[2].trim()
    const state = status(entry[2])
    const failures = output.match(new RegExp(FAILURES_RE.source, 'gi'))?.at(-1)
    return [{
      // The leading `cd … &&` is where it ran, not what ran.
      command: parts[1].trim().replace(/^cd\s+\S+\s*(?:&&|;)\s*/, ''),
      status: failures && !state.failed ? `${state.status}，但输出中有 ${failures}` : state.status,
      attention: state.failed || Boolean(failures),
      output,
      tail: summary(output)
    }]
  })
}
