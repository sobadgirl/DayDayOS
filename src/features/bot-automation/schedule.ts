import type { CronJob } from './types'

/** 表单里的频率预设；落到 Hermes 的仍然是原生 schedule 字符串。 */
export type Frequency = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'once' | 'custom'
export type ScheduleForm = { frequency: Frequency; time: string; weekday: string; date: string; custom: string }

export const DEFAULT_SCHEDULE = '0 9 * * *'
export const frequencyOptions: { value: Frequency; label: string }[] = [
  { value: 'hourly', label: '每小时' }, { value: 'daily', label: '每天' }, { value: 'weekdays', label: '工作日' },
  { value: 'weekly', label: '每周' }, { value: 'once', label: '单次' }, { value: 'custom', label: '自定义' }
]
const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
export const weekdayOptions = [1, 2, 3, 4, 5, 6, 0].map(day => ({ value: String(day), label: weekdayNames[day] }))

const pad = (value: number) => String(value).padStart(2, '0')

export const rawSchedule = (job: CronJob) => job.schedule?.expr ?? job.schedule?.display ?? job.schedule_display ?? ''

/** 只识别能无损还原成预设的 cron；其余一律当自定义，避免改写原表达式。 */
function parseCron(expr: string): Pick<ScheduleForm, 'frequency' | 'time' | 'weekday'> | null {
  const match = /^(\d{1,2}) (\d{1,2}|\*) \* \* (\*|1-5|[0-6])$/.exec(expr.trim())
  if (!match) return null
  const [, minute, hour, day] = match
  if (Number(minute) > 59 || hour !== '*' && Number(hour) > 23) return null
  if (hour === '*') return day === '*' ? { frequency: 'hourly', time: `00:${pad(Number(minute))}`, weekday: '1' } : null
  const time = `${pad(Number(hour))}:${pad(Number(minute))}`
  if (day === '*') return { frequency: 'daily', time, weekday: '1' }
  if (day === '1-5') return { frequency: 'weekdays', time, weekday: '1' }
  return { frequency: 'weekly', time, weekday: day }
}

export function scheduleForm(expr: string): ScheduleForm {
  const base: ScheduleForm = { frequency: 'daily', time: '09:00', weekday: '1', date: '', custom: expr }
  if (!expr) return { ...base, frequency: 'custom' }
  const parsed = parseCron(expr)
  return parsed ? { ...base, ...parsed } : { ...base, frequency: 'custom' }
}

export function buildSchedule({ frequency, time, weekday, date, custom }: ScheduleForm): string {
  if (frequency === 'custom') return custom
  if (frequency === 'once') return date
  const [hour, minute] = time.split(':').map(value => value === '' ? NaN : Number(value))
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return ''
  if (frequency === 'hourly') return `${minute} * * * *`
  return `${minute} ${hour} * * ${frequency === 'daily' ? '*' : frequency === 'weekdays' ? '1-5' : weekday}`
}

function describeExtendedCron(expr: string): string | null {
  const monthly = /^(\d{1,2}) (\d{1,2}) (\d{1,2}) \* \*$/.exec(expr.trim())
  if (monthly) {
    const [, minute, hour, dom] = monthly
    if (Number(minute) <= 59 && Number(hour) <= 23 && Number(dom) >= 1 && Number(dom) <= 31) {
      return `每月 ${Number(dom)} 日 ${pad(Number(hour))}:${pad(Number(minute))}`
    }
  }
  const byMonths = /^(\d{1,2}) (\d{1,2}) (\d{1,2}) ([\d,]+) \*$/.exec(expr.trim())
  if (byMonths) {
    const [, minute, hour, dom, months] = byMonths
    if (Number(minute) <= 59 && Number(hour) <= 23 && Number(dom) >= 1 && Number(dom) <= 31) {
      const list = months.split(',').map(Number).filter(m => m >= 1 && m <= 12)
      const isQuarter = list.length === 4 && list.join(',') === '1,4,7,10'
      const time = `${pad(Number(hour))}:${pad(Number(minute))}`
      if (isQuarter) return `每季度首月（1/4/7/10 月）${Number(dom)} 日 ${time}`
      if (list.length) return `每年 ${list.join('/')} 月 ${Number(dom)} 日 ${time}`
    }
  }
  return null
}

export function describeSchedule(job: CronJob): string {
  const expr = rawSchedule(job)
  const parsed = parseCron(expr)
  if (parsed) {
    if (parsed.frequency === 'hourly') return `每小时的第 ${Number(parsed.time.slice(3))} 分钟`
    const prefix = parsed.frequency === 'daily' ? '每天' : parsed.frequency === 'weekdays' ? '工作日' : `每${weekdayNames[Number(parsed.weekday)]}`
    return `${prefix} ${parsed.time}`
  }
  const extended = describeExtendedCron(expr)
  if (extended) return extended
  return job.schedule_display || job.schedule?.display || expr || '未提供执行时间'
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : value
}
