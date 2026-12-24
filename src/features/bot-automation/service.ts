import { nativeHttp, NativeHttpError } from '../../services/native-http'
import type { CronDraft, CronJob, CronRun, DeliveryTarget } from './types'
const jobPath = (id: string) => `/api/cron/jobs/${encodeURIComponent(id)}`
export class CronSavedError extends Error { constructor(public readonly jobId: string) { super('任务已保存，但调度器注册尚未成功。请刷新后对该任务暂停/启用或编辑以重试，不要重复创建。'); this.name = 'CronSavedError' } }
export class CronCreateUncertainError extends Error { constructor() { super('创建结果尚未确认，请先刷新任务清单检查；不要立即重复创建。'); this.name = 'CronCreateUncertainError' } }
export const cronService = {
  list: (profile: string, signal?: AbortSignal) => nativeHttp<CronJob[]>('/api/cron/jobs', profile, { signal }),
  listByWorkdir: async (
    workdir: string,
    options?: { profiles?: string[]; match?: 'exact' | 'prefix'; includeDisabled?: boolean; signal?: AbortSignal },
  ): Promise<CronJob[]> => {
    const trimmed = workdir.trim()
    if (!trimmed) throw new Error('请先提供有效的 workdir 路径。')
    const params = new URLSearchParams({ workdir: trimmed })
    if (options?.profiles?.length) params.set('profiles', options.profiles.join(','))
    if (options?.match) params.set('match', options.match)
    if (options?.includeDisabled !== undefined) params.set('include_disabled', String(options.includeDisabled))
    const response = await fetch(`/api/plugins/daydayos/cron/jobs?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
      signal: options?.signal,
    })
    if (!response.ok) {
      const payload = await response.json().catch(() => null)
      const detail = payload && typeof payload === 'object' && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `HTTP ${response.status}`
      throw new Error(detail)
    }
    const data = await response.json()
    if (!Array.isArray(data)) throw new Error('DayDayOS 插件未返回有效的定时任务列表。')
    return data as CronJob[]
  },
  get: (profile: string, id: string) => nativeHttp<CronJob>(jobPath(id), profile),
  targets: async (profile: string) => (await nativeHttp<{ targets: DeliveryTarget[] }>('/api/cron/delivery-targets', profile)).targets,
  create: async (profile: string, draft: CronDraft) => {
    try { return await nativeHttp<CronJob>('/api/cron/jobs', profile, { method: 'POST', body: draft }) }
    catch (error) {
      if (error instanceof NativeHttpError) {
        const detail = error.detail as { job_saved?: boolean; job_id?: string } | undefined
        if (error.status === 424 && detail?.job_saved && detail.job_id) throw new CronSavedError(detail.job_id)
        if (error.status === 0 || error.status >= 200 && error.status < 300) throw new CronCreateUncertainError()
      }
      throw error
    }
  },
  update: (profile: string, id: string, updates: Partial<CronDraft>) => nativeHttp<CronJob>(jobPath(id), profile, { method: 'PUT', body: { updates } }),
  action: (profile: string, id: string, action: 'pause' | 'resume' | 'trigger' | 'cancel') => nativeHttp<CronJob | { cancelled: boolean }>(`${jobPath(id)}/${action}`, profile, { method: 'POST' }),
  remove: (profile: string, id: string) => nativeHttp<{ ok: boolean }>(jobPath(id), profile, { method: 'DELETE' }),
  runs: async (profile: string, id: string) => (await nativeHttp<{ runs: CronRun[] }>(`${jobPath(id)}/runs?limit=20`, profile)).runs
}
