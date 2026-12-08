import { useEffect, useRef, useState } from 'react'
import { nativeHttp } from '../../services/native-http'
import { readDataUrl } from './attachments'

/** Desktop's dictation fallback path: record, then `POST /api/audio/transcribe` with the profile's STT. */
export type Transcribe = (profile: string, audio: Blob) => Promise<string>

export const transcribeRecording: Transcribe = async (profile, audio) => {
  const result = await nativeHttp<{ transcript?: unknown }>('/api/audio/transcribe', profile, {
    method: 'POST', body: { data_url: await readDataUrl(audio), mime_type: audio.type || 'audio/webm' }, sensitive: true
  })
  if (typeof result.transcript !== 'string') throw new Error('Hermes 没有返回转写结果。')
  return result.transcript.trim()
}

const MAX_SECONDS = 120
export const canRecord = () => typeof window !== 'undefined' && Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia)

export function useDictation(profile: string, onText: (text: string) => void, onError: (message: string) => void, transcribe: Transcribe = transcribeRecording) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle')
  const recorder = useRef<MediaRecorder | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const generation = useRef(0)
  const callbacks = useRef({ onText, onError })
  callbacks.current = { onText, onError }

  const release = (value: MediaRecorder | null) => value?.stream.getTracks().forEach(track => track.stop())
  const cancel = () => {
    generation.current++
    window.clearTimeout(timer.current)
    const current = recorder.current
    recorder.current = null
    if (current && current.state !== 'inactive') current.stop()
    release(current)
    setState('idle')
  }
  // A recording never follows the user to another BOT, and the microphone closes with the box.
  useEffect(() => cancel, [profile])

  const start = async () => {
    const run = ++generation.current
    setState('starting')
    try {
      if (!canRecord()) throw new Error('unsupported')
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (run !== generation.current) { stream.getTracks().forEach(track => track.stop()); return }
      const chunks: Blob[] = []
      const next = new MediaRecorder(stream)
      next.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      next.onstop = () => {
        window.clearTimeout(timer.current)
        release(next)
        if (run !== generation.current) return
        recorder.current = null
        setState('transcribing')
        void transcribe(profile, new Blob(chunks, { type: next.mimeType || 'audio/webm' })).then(text => {
          if (run !== generation.current) return
          if (text) callbacks.current.onText(text)
          else callbacks.current.onError('没有识别到语音内容。')
        }).catch(() => { if (run === generation.current) callbacks.current.onError('语音转写失败。请确认 Hermes 已配置语音识别后重试。') })
          .finally(() => { if (run === generation.current) setState('idle') })
      }
      recorder.current = next
      next.start()
      setState('recording')
      timer.current = window.setTimeout(() => { if (next.state !== 'inactive') next.stop() }, MAX_SECONDS * 1000)
    } catch {
      if (run !== generation.current) return
      setState('idle')
      callbacks.current.onError('无法使用麦克风。请在浏览器中允许录音（需要 localhost 或 HTTPS）。')
    }
  }
  const toggle = () => {
    if (state === 'idle') void start()
    else if (state === 'recording') recorder.current?.stop()
    else if (state === 'starting') cancel()
  }
  return { state, toggle, cancel }
}
