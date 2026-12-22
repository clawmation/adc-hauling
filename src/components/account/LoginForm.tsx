'use client'
import { useActionState } from 'react'
import type { Dictionary } from '@/i18n/get-dictionary'
import type { LoginState } from '@/lib/server/accounts/login'

/** Email and password, for the owner's pages and for business accounts. */
export function LoginForm({
  action: logIn,
  text: t,
}: {
  action: (state: LoginState, form: FormData) => Promise<LoginState>
  text: Dictionary['account']['login']
}) {
  const [state, action, pending] = useActionState<LoginState, FormData>(logIn, { error: null, email: '' })
  return (
    <form className="card step" action={action}>
      <div role="alert">{state.error && <p className="form-alert">{t[state.error]}</p>}</div>
      <div className="field">
        <label htmlFor="email">{t.email}</label>
        <input id="email" name="email" type="email" autoComplete="username" required defaultValue={state.email} />
      </div>
      <div className="field">
        <label htmlFor="password">{t.password}</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? t.busy : t.submit}</button>
    </form>
  )
}
