'use client'
import { useActionState } from 'react'
import { ownerLogin, type LoginState } from '@/app/admin/actions'

const MESSAGES = {
  wrong: 'That email and password don’t match. Check both and try again.',
  limited: 'Too many tries. Wait an hour, then try again.',
  down: 'Login isn’t working right now. Try again in a few minutes.',
}

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(ownerLogin, { error: null, email: '' })
  return (
    <form className="card step" action={action}>
      <div role="alert">{state.error && <p className="form-alert">{MESSAGES[state.error]}</p>}</div>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required defaultValue={state.email} />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? 'Logging in…' : 'Log in'}</button>
    </form>
  )
}
