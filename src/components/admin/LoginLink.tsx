'use client'
import { useActionState, useState, useSyncExternalStore } from 'react'
import { makeLoginLink, type LinkState } from '@/app/admin/actions'

const noSubscribe = () => () => {}

/** Makes a one-time link for a business to pick its password, and shows it once to copy and send. */
export function LoginLink({ companyId, reset }: { companyId: string; reset: boolean }) {
  const [state, action, pending] = useActionState<LinkState>(() => makeLoginLink(companyId), null)
  const [copied, setCopied] = useState<string | null>(null)
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => '')
  if (state && 'path' in state) {
    const url = origin + state.path
    return (
      <div className="field">
        <label htmlFor={`link-${companyId}`}>Send this link to {state.email}</label>
        <input id={`link-${companyId}`} readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn btn-quiet" type="button" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(url), () => {})}>
          Copy link
        </button>
        <p className="fine" role="status">{copied === url ? 'Copied. ' : ''}It works once, for 7 days.</p>
      </div>
    )
  }
  return (
    <form action={action}>
      <div role="alert">{state && 'error' in state && <p className="form-alert">{state.error}</p>}</div>
      <button className="btn btn-quiet" type="submit" disabled={pending}>{reset ? 'Make a new-password link' : 'Make a login link'}</button>
    </form>
  )
}
