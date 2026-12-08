import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { CronModal } from './CronModal'
import { Select } from '../../components/ui/Select'
import { buildSchedule, frequencyOptions, scheduleForm, weekdayOptions, type ScheduleForm } from './schedule'
import type { CronDraft, DeliveryTarget } from './types'

type Props = {
  title: string; creating: boolean; busy: boolean; draft: CronDraft; targets: DeliveryTarget[]; targetError: string; error: string
  onChange: (patch: Partial<CronDraft>) => void; onRetryTargets: () => void; onSubmit: () => void; onCancel: () => void
}

export function CronJobForm({ title, creating, busy, draft, targets, targetError, error, onChange, onRetryTargets, onSubmit, onCancel }: Props) {
  // 频率控件只在用户改动时回写 schedule，未改动的原表达式保持原样。
  const [form, setForm] = useState<ScheduleForm>(() => scheduleForm(draft.schedule))
  const uid = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const [initialDraft] = useState(() => JSON.stringify(draft))
  useEffect(() => { nameInput.current?.focus() }, [])
  const close = () => {
    if (busy) return
    if (JSON.stringify(draft) !== initialDraft && !window.confirm('有未保存的修改。确定放弃并关闭吗？')) return
    onCancel()
  }
  const update = (patch: Partial<ScheduleForm>) => {
    const next = { ...form, ...patch }
    // 从预设切到自定义时带上当前表达式，方便在此基础上修改。
    if (patch.frequency === 'custom' && form.frequency !== 'custom') next.custom = draft.schedule
    setForm(next)
    onChange({ schedule: buildSchedule(next) })
  }
  const timed = form.frequency === 'daily' || form.frequency === 'weekdays' || form.frequency === 'weekly'
  const deliverOptions = [
    ...(!targets.some(target => target.id === draft.deliver) ? [{ value: draft.deliver, label: draft.deliver === 'local' ? '仅保存运行结果' : draft.deliver }] : []),
    ...targets.map(target => ({ value: target.id, label: target.id === 'local' ? '仅保存运行结果' : `${target.name}${target.home_target_set ? '' : '（未配置接收位置）'}`, disabled: !target.home_target_set }))
  ]

  return <CronModal labelledBy={`${uid}-title`} onClose={close}>
    <header><h2 id={`${uid}-title`}>{title}</h2><button type="button" className="icon-button" aria-label="关闭" disabled={busy} onClick={close}><X size={18} /></button></header>
    <form className="management-form cron-form" aria-label={creating ? '创建定时任务' : '编辑定时任务'} onSubmit={event => { event.preventDefault(); onSubmit() }}>
    <label>任务名称<input ref={nameInput} value={draft.name} onChange={event => onChange({ name: event.target.value })} disabled={busy} placeholder="例如 每日晨报" /></label>
    <label>任务内容<textarea className="cron-instructions" value={draft.prompt} onChange={event => onChange({ prompt: event.target.value })} disabled={busy} placeholder="每次执行时交给 BOT 的指令" /></label>

    <fieldset className="cron-schedule" disabled={busy}>
      <legend>执行计划</legend>
      <div className="cron-frequency" role="radiogroup" aria-label="执行频率">
        {frequencyOptions.map(option => <button key={option.value} type="button" role="radio" aria-checked={form.frequency === option.value} onClick={() => update({ frequency: option.value })}>{option.label}</button>)}
      </div>
      <div className="cron-schedule-fields">
        {form.frequency === 'weekly' && <label>星期<Select aria-label="星期" value={form.weekday} onChange={weekday => update({ weekday })} disabled={busy} options={weekdayOptions} /></label>}
        {timed && <label>时间<input type="time" required value={form.time} onChange={event => update({ time: event.target.value })} /></label>}
        {form.frequency === 'hourly' && <label>第几分钟<input type="number" min={0} max={59} required value={Number(form.time.slice(3))} onChange={event => update({ time: `${form.time.slice(0, 2)}:${String(Math.min(59, Math.max(0, Math.trunc(Number(event.target.value) || 0)))).padStart(2, '0')}` })} /></label>}
        {form.frequency === 'once' && <label>执行日期与时间<input type="datetime-local" required value={form.date} onChange={event => update({ date: event.target.value })} /></label>}
        {form.frequency === 'custom' && <label className="cron-custom">执行时间<input required value={form.custom} onChange={event => update({ custom: event.target.value })} placeholder="例如 0 9 * * * 或 every 2h" /></label>}
      </div>
      <small>{form.frequency === 'custom' ? '支持 Hermes 的 Cron、间隔和单次时间格式。' : '时间按 Hermes 服务端时区计算，可在高级设置中指定时区。'}</small>
    </fieldset>

    <label>结果发送到<Select aria-label="结果发送到" value={draft.deliver} onChange={deliver => onChange({ deliver })} disabled={busy} options={deliverOptions} /></label>
    {targetError && <div className="management-error" role="alert">无法读取发送目标。<button type="button" className="ghost-action" onClick={onRetryTargets}>重试读取目标</button></div>}

    <details className="cron-advanced">
      <summary>高级设置</summary>
      <label>工作目录（可选）<input value={draft.workdir} onChange={event => onChange({ workdir: event.target.value })} disabled={busy} /></label>
      <label>时区（可选）<input value={draft.timezone ?? ''} onChange={event => onChange({ timezone: event.target.value })} placeholder="Asia/Shanghai" disabled={busy} /></label>
      <label>错过执行时<Select aria-label="错过执行时" value={draft.catch_up == null ? '' : String(draft.catch_up)} disabled={busy} onChange={value => onChange({ catch_up: value === '' ? null : value === 'true' })} options={[{ value: '', label: '沿用 Hermes 默认' }, { value: 'true', label: '恢复后补跑一次' }, { value: 'false', label: '跳过' }]} /></label>
      <label>脚本路径<input value={draft.script ?? ''} onChange={event => onChange({ script: event.target.value })} disabled={busy} aria-describedby="cron-script-location" placeholder="可选，例如 daily-report.py" /></label>
      <small id="cron-script-location">脚本必须是该 BOT 的 Hermes 配置目录下 scripts 文件夹内的现有文件。可填写相对该文件夹的路径，例如 daily-report.py；绝对路径也必须在该文件夹内。</small>
      <label className="inline-check"><input type="checkbox" checked={draft.no_agent ?? false} onChange={event => onChange({ no_agent: event.target.checked })} disabled={busy} />只运行脚本，不调用模型</label>
    </details>

    {creating && <label className="inline-check"><input type="checkbox" checked={draft.paused ?? true} onChange={event => onChange({ paused: event.target.checked })} disabled={busy} />创建后先暂停，确认后再启用</label>}
    <div className="cron-form-footer">
    {error && <div className="management-error" role="alert">{error}</div>}
    <div className="management-actions cron-form-actions">
      <button type="submit" className="primary-action" disabled={busy}>保存任务</button>
      <button type="button" className="ghost-action" disabled={busy} onClick={close}>取消编辑</button>
    </div>
    </div>
    </form>
  </CronModal>
}
