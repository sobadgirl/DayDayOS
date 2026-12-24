// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MessageList } from '../src/features/chat-messages/MessageList'
import { projectTranscript } from '../src/features/chat-messages/native-transcript'

afterEach(cleanup)

describe('Hermes v1.0 transcript projection and notice rendering', () => {
  it('filters hidden and model_only micro-compaction rows (object and JSON string metadata)', () => {
    const projected = projectTranscript([
      { id: 1, role: 'user', content: 'Keep me' },
      { id: 2, role: 'assistant', content: 'hidden row', display_kind: 'hidden' },
      { id: 3, role: 'assistant', content: 'merged object', display_metadata: { model_only: true } },
      { id: 4, role: 'tool', tool_name: 'search', display_metadata: '{"model_only":true}', content: 'opaque' },
      { id: 5, role: 'assistant', content: 'Visible reply' },
    ])
    expect(projected.map(item => [item.rowId, item.text])).toEqual([
      [1, 'Keep me'],
      [5, 'Visible reply'],
    ])
  })

  it('projects content_refused, failed_turn, model_switch, auto_continue, personality_switch and plugin_card rows', () => {
    const projected = projectTranscript([
      { id: 10, role: 'assistant', content: '', display_kind: 'content_refused', display_metadata: JSON.stringify({ content_refused: { notice: '触发安全边界，已中止生成' } }) },
      { id: 11, role: 'assistant', content: '', display_kind: 'failed_turn', display_metadata: { error: 'Upstream timeout 504' } },
      { id: 12, role: 'system', content: '', display_kind: 'model_switch', display_metadata: { display_text: '已切换至 claude-opus-4-6' } },
      { id: 13, role: 'system', content: '', display_kind: 'auto_continue' },
      { id: 14, role: 'system', content: '', display_kind: 'personality_switch' },
      { id: 15, role: 'assistant', content: '', display_kind: 'plugin_card', display_metadata: { display_text: '插件诊断完成\n详细摘要' } },
    ])

    expect(projected).toHaveLength(6)
    expect(projected[0].contentRefused).toEqual({ notice: '触发安全边界，已中止生成' })
    expect(projected[1]).toMatchObject({ notice: 'failed_turn', text: 'Upstream timeout 504' })
    expect(projected[2]).toMatchObject({ notice: 'model_switch', text: '已切换至 claude-opus-4-6' })
    expect(projected[3]).toMatchObject({ notice: 'auto_continue', text: '已继续中断的回复' })
    expect(projected[4]).toMatchObject({ notice: 'personality_switch', text: '已切换性格预设' })
    expect(projected[5]).toMatchObject({ notice: 'plugin_card', text: '插件诊断完成\n详细摘要' })
  })

  it('renders refused responses with is-refused state and folds machine notices in MessageList', () => {
    const messages = projectTranscript([
      { id: 20, role: 'assistant', content: '部分已生成内容', display_kind: 'content_refused', display_metadata: { content_refused: { notice: '模型拒绝继续输出' } } },
      { id: 21, role: 'assistant', content: '', display_kind: 'failed_turn', display_metadata: { display_text: '请求被上游拒绝' } },
      { id: 22, role: 'system', content: '', display_kind: 'model_switch', display_metadata: { display_text: '切换为 sonnet' } },
      { id: 23, role: 'system', content: '', display_kind: 'auto_continue' },
      { id: 24, role: 'system', content: '', display_kind: 'personality_switch' },
      { id: 25, role: 'assistant', content: '', display_kind: 'plugin_card', display_metadata: { display_text: 'Plugin Status Card' } },
    ])

    const view = render(<MessageList messages={messages} />)
    const refusedRow = view.container.querySelector('.message-row.is-refused')
    expect(refusedRow).toBeTruthy()
    expect(screen.getByRole('note').textContent).toBe('模型拒绝继续输出')
    expect(screen.getByText('部分已生成内容')).toBeTruthy()
    expect(screen.getByText('本次生成未完成')).toBeTruthy()
    expect(screen.getByText('已切换模型')).toBeTruthy()
    expect(screen.getByText('已继续中断的回复')).toBeTruthy()
    expect(screen.getByText('已切换性格预设')).toBeTruthy()
    expect(screen.getByText('Plugin Status Card')).toBeTruthy()
  })
})
