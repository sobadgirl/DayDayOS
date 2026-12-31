import { useCallback, useEffect, useRef, useState } from 'react'
import type { DesktopBridge, LocalStep, SetupProgress } from '../../services/desktop'

type Stage =
  | { kind: 'workspace' | 'checking' | 'stopping' | 'stopFailed' }
  | { kind: 'welcome'; stopped?: boolean }
  | { kind: 'upgrade' }
  | { kind: 'installing'; step: LocalStep }
  | { kind: 'blocked'; step: LocalStep; error: string }
  | { kind: 'connecting'; origin: string }

export function useDesktopSetup(bridge?: DesktopBridge) {
  const setup = bridge?.setup
  const [stage, setStage] = useState<Stage>(() => ({ kind: setup ? 'checking' : 'workspace' }))
  const [log, setLog] = useState<string[]>([])
  const active = useRef<AbortController | null>(null)
  const stopping = useRef(false)
  const connected = useRef(false)

  useEffect(() => {
    if (!setup) return
    let current = true
    // A first launch only reads the marker. Do not launch Hermes or probe a
    // port until the user chooses local installation.
    void setup.required().then(required => {
      if (current) setStage({ kind: required ? 'welcome' : 'workspace' })
    }).catch(() => {
      if (current) setStage({ kind: 'welcome' })
    })
    return () => { current = false; active.current?.abort(); active.current = null }
  }, [setup])

  const run = useCallback(async () => {
    if (!setup || active.current || stopping.current) return
    const controller = new AbortController()
    active.current = controller
    const current = () => !controller.signal.aborted
    let step: LocalStep = 'inspect'
    const advance = (next: LocalStep) => {
      step = next
      setStage({ kind: 'installing', step })
    }
    setLog([])
    advance('inspect')
    const progress = (update: SetupProgress) => {
      if (!current()) return
      if (update.type === 'log') setLog(lines => [...lines.slice(-49), update.line])
      else if (update.status === 'running') advance(update.id)
    }
    const unsubscribe = setup.onProgress(progress)
    try {
      let result = await setup.inspect()
      if (!current()) return
      if (result.state === 'missing' || result.state === 'needsSetup') {
        if (result.upgrade && stage.kind !== 'upgrade') { setStage({ kind: 'upgrade' }); return }
        result = await setup.install(result.upgrade === true && stage.kind === 'upgrade')
        if (!current()) return
      }
      if (result.state === 'skip') { setStage({ kind: 'workspace' }); return }
      if (result.state === 'blocked') { setStage({ kind: 'blocked', step: result.step ?? step, error: result.error }); return }
      if (result.state !== 'running' && result.state !== 'stopped') throw new Error()
      if (result.state === 'stopped') {
        advance('connect')
        // The connection screen rechecks health even if this acknowledgement is lost.
        await bridge.startLocalConnection?.().catch(() => undefined)
      }
      if (current()) {
        connected.current = true
        setStage({ kind: 'connecting', origin: result.origin })
      }
    } catch {
      if (current()) setStage({ kind: 'blocked', step, error: '无法确认这一步的结果。请点「重新检查」。' })
    } finally {
      unsubscribe()
      if (active.current === controller) active.current = null
    }
  }, [bridge, setup, stage.kind])

  const stop = useCallback(async () => {
    if (!setup || stopping.current) return
    stopping.current = true
    active.current?.abort()
    setStage({ kind: 'stopping' })
    try {
      const result = await setup.stop()
      if (!result.ok) throw new Error()
      // Discard an established workspace identity, any pending sign-in and
      // the gateway event stream together. The completion marker is untouched.
      if (connected.current) { window.location.reload(); return }
      active.current = null
      setLog([])
      setStage({ kind: 'welcome', stopped: true })
    } catch {
      setStage({ kind: 'stopFailed' })
    } finally {
      stopping.current = false
    }
  }, [setup])

  const enter = useCallback(() => setStage({ kind: 'workspace' }), [])
  return { setup, stage, log, run, stop, enter, canConnect: stage.kind === 'workspace' || stage.kind === 'connecting' }
}

export type SetupController = ReturnType<typeof useDesktopSetup>
