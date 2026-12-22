import 'server-only'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { EmailSender } from './types'

/** For local development and tests: writes each email to `<dir>/<timestamp>-<key>.json` instead of sending it. */
export function createOutboxSender(dir = '.outbox'): EmailSender {
  return {
    async send(e) {
      try {
        await mkdir(dir, { recursive: true })
        const name = `${Date.now()}-${e.idempotencyKey.replace(/[\\/]/g, '_')}.json`
        await writeFile(path.join(dir, name), JSON.stringify(e, null, 2))
        return { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
