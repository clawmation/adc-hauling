'use client'

import { useEffect, useRef } from 'react'

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
// Under the photo hook's 60 s, so a widget that never answers is given up here first, and the
// next getToken resets it and asks again instead of waiting on the stuck one.
const TOKEN_TIMEOUT_MS = 50_000

type RenderOptions = {
  sitekey: string
  execution: 'execute'
  appearance: 'interaction-only'
  size: 'normal' | 'compact'
  retry: 'never'
  'refresh-expired': 'never'
  'response-field': false
  callback: (token: string) => void
  'error-callback': (code: string) => boolean
  'expired-callback': () => void
  'timeout-callback': () => void
}

type TurnstileApi = {
  render: (container: HTMLElement, options: RenderOptions) => string | undefined
  execute: (container: HTMLElement) => void
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let loading: Promise<TurnstileApi> | null = null

/** Loads Cloudflare's script once per page, however many widgets ask; a failed load can be tried again. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_SRC
    script.async = true
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile did not load')))
    script.onerror = () => {
      script.remove()
      loading = null
      reject(new Error('turnstile did not load'))
    }
    document.head.append(script)
  })
  return loading
}

/**
 * Cloudflare Turnstile, rendered explicitly and invisible unless Cloudflare needs the visitor to
 * do something. `onReady` gets `getToken`: each call resets the widget and runs it again, because
 * a token works once. Calls made while one is running share its token.
 */
export function Turnstile({
  siteKey,
  onReady,
}: {
  siteKey: string
  onReady: (getToken: () => Promise<string>) => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = ref.current
    if (!container) return
    let disposed = false
    let widgetId: string | undefined
    let waiting: { resolve: (t: string) => void; reject: (e: Error) => void; timer: number } | null = null
    let shared: Promise<string> | null = null
    const settle = (result: { token: string } | { error: Error }) => {
      const w = waiting
      waiting = null
      if (!w) return
      clearTimeout(w.timer)
      if ('token' in result) w.resolve(result.token)
      else w.reject(result.error)
    }

    // Loaded and rendered once; a failed load or render is tried again by the next getToken.
    let ready: Promise<{ api: TurnstileApi; id: string }> | null = null
    const prepare = () => {
      if (ready) return ready
      const attempt = loadTurnstile().then((api) => {
        if (disposed) throw new Error('turnstile removed')
        widgetId ??= api.render(container, {
          sitekey: siteKey,
          execution: 'execute',
          appearance: 'interaction-only',
          // the normal widget is 300 px wide; a narrow phone gets the compact one
          size: container.clientWidth < 300 ? 'compact' : 'normal',
          retry: 'never',
          'refresh-expired': 'never',
          'response-field': false,
          callback: (token) => settle({ token }),
          'error-callback': (code) => {
            settle({ error: new Error(`turnstile error ${code}`) })
            return true
          },
          'expired-callback': () => settle({ error: new Error('turnstile token expired') }),
          'timeout-callback': () => settle({ error: new Error('turnstile challenge timed out') }),
        })
        if (!widgetId) throw new Error('turnstile did not render')
        return { api, id: widgetId }
      })
      ready = attempt
      attempt.catch(() => {
        if (ready === attempt) ready = null
      })
      return attempt
    }
    prepare().catch(() => {})

    const getToken = () => {
      shared ??= prepare()
        .then(
          ({ api, id }) =>
            new Promise<string>((resolve, reject) => {
              const timer = window.setTimeout(() => settle({ error: new Error('turnstile timed out') }), TOKEN_TIMEOUT_MS)
              waiting = { resolve, reject, timer }
              api.reset(id)
              api.execute(container)
            }),
        )
        .finally(() => {
          shared = null
        })
      return shared
    }
    onReady(getToken)

    return () => {
      disposed = true
      settle({ error: new Error('turnstile removed') })
      if (widgetId) window.turnstile?.remove(widgetId)
    }
  }, [siteKey, onReady])

  return <div ref={ref} className="turnstile" />
}
