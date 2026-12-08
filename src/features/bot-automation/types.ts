export type CronJob = {
  id: string; profile?: string; hermes_home?: string; name?: string | null; prompt?: string | null; enabled: boolean; state?: string | null
  schedule?: { kind?: string; expr?: string; display?: string; every?: string; at?: string }; schedule_display?: string | null
  deliver?: string | null; workdir?: string | null; timezone?: string | null; catch_up?: boolean | null
  next_run_at?: string | null; last_run_at?: string | null; last_error?: string | null
  skills?: string[]; skill?: string | null; no_agent?: boolean; script?: string | null; model?: string | null; provider?: string | null
  live_execution?: { id: string; status: string } | null; latest_execution?: { id: string; status: string; error?: string | null } | null
}
export type CronDraft = { name: string; prompt: string; schedule: string; deliver: string; workdir: string; timezone?: string; catch_up?: boolean | null; paused?: boolean; script?: string; no_agent?: boolean }
export type CronRun = { id: string; profile?: string; source?: string; title?: string; preview?: string; started_at?: number; ended_at?: number | null; messages?: number }
export type DeliveryTarget = { id: string; name: string; home_target_set: boolean; home_env_var?: string | null }
