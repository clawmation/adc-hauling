import type { Ref } from 'react'

/**
 * A field people never see or reach. Bots that fill in every field put text in it, and the
 * server refuses a request that starts with any (`website` in startRequestSchema).
 */
export function Honeypot({ ref }: { ref: Ref<HTMLInputElement> }) {
  return (
    <div className="trap" aria-hidden="true">
      <label>
        Website <input ref={ref} type="text" name="website" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  )
}
