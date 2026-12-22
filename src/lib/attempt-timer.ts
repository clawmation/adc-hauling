/**
 * Calls `onExpire` once `ms` have passed, unless cleared first. `pause` stops the clock (a person
 * is answering a challenge); `resume` gives a fresh `ms` window. Once it has fired or been
 * cleared, every call does nothing.
 */
export function attemptTimer(ms: number, onExpire: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let over = false
  const start = () => {
    timer = setTimeout(() => {
      over = true
      timer = null
      onExpire()
    }, ms)
  }
  const stop = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  start()
  return {
    pause: () => stop(),
    resume: () => {
      if (!over && timer === null) start()
    },
    clear: () => {
      over = true
      stop()
    },
  }
}
