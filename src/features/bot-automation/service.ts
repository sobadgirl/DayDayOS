import { nativeHttp, NativeHttpError } from '../../services/native-http'
import type { CronDraft, CronJob, CronRun, DeliveryTarget } from './types'
const jobPath = (id: string) => `/api/cron/jobs/${encodeURIComponent(id)}`
export class CronSavedError extends Error { constructor(public readonly jobId: string) { super('任务已保存，但调度器注册尚未成功。请刷新后对该任务暂停/启用或编辑以重试，不要重复创建。'); this.name = 'CronSavedError' } }
export class CronCreateUncertainError extends Error { constructor() { super('创建结果尚未确认，请先刷新任务清单检查；不要立即重复创建。'); this.name = 'CronCreateUncertainError' } }
export const cronService = {
  list: (profile: string, signal?: AbortSignal) => nativeHttp<CronJob[]>('/api/cron/jobs', profile, { signal }),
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
