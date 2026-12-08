import { useEffect, useState } from 'react'

export const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : '操作失败，请重试。'

/** A profile/selection change fences all late responses from the prior resource. */
export function useResource<T>(key: string, load: () => Promise<T>) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ key: string; value?: T; error: string; loading: boolean }>()
  useEffect(() => {
    let current = true
    setState(previous => ({ key, value: previous?.key === key ? previous.value : undefined, error: '', loading: true }))
    void load().then(value => { if (current) setState({ key, value, error: '', loading: false }) })
      .catch(cause => { if (current) setState(previous => ({ key, value: previous?.key === key ? previous.value : undefined, error: messageOf(cause), loading: false })) })
    return () => { current = false }
  }, [key, load, revision])
  const visible = state?.key === key ? state : undefined
  return { value: visible?.value, error: visible?.error ?? '', loading: !visible || visible.loading, retry: () => setRevision(value => value + 1) }
}
