import { useEffect, useRef } from 'react'
import type { HermesAuthProvider } from '../services/auth'
import { LoginView } from './LoginView'
import './hermes-status.css'

export type HermesAuthDialogProps = {
  providers: HermesAuthProvider[]
  currentOrigin?: string
  initialError?: string
  onLogin: (provider: string, username: string, password: string, remoteUrl?: string) => Promise<void>
  onSwitchBackend?: () => void
  onClose: () => void
}

export function HermesAuthDialog({ providers, currentOrigin, initialError, onLogin, onSwitchBackend, onClose }: HermesAuthDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const node = dialog.current
      if (!node) return
      if (typeof node.showModal === 'function') { if (!node.open) node.showModal() }
      else node.setAttribute('open', '')
    })
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <dialog ref={dialog} className="hs-auth-dialog" aria-label="认证当前 Hermes 后端" onCancel={event => { event.preventDefault(); onClose() }}>
      <LoginView
        providers={providers}
        currentOrigin={currentOrigin}
        initialError={initialError}
        onLogin={onLogin}
        onSwitchBackend={onSwitchBackend}
        onClose={onClose}
      />
    </dialog>
  )
}
