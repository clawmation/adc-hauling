import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { createServiceClient } from '@/lib/server/supabase'
import { sweepStaleTestRows } from '../helpers/sweep'
import { assertEnvTestTarget } from '../helpers/target-guard'

export const FIXTURES = 'tests/fixtures/.generated'

/** Draws a JPEG of the given size in a real browser, so it decodes like a phone photo. */
async function drawJpeg(width: number, height: number): Promise<Buffer> {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const dataUrl = await page.evaluate(
      ({ width, height }) => {
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        const ctx = c.getContext('2d')!
        const g = ctx.createLinearGradient(0, 0, width, height)
        g.addColorStop(0, '#04214e')
        g.addColorStop(1, '#5cb8ff')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = '#fdfefe'
        ctx.fillRect(width / 4, height / 4, width / 2, height / 2)
        return c.toDataURL('image/jpeg', 0.9)
      },
      { width, height },
    )
    return Buffer.from(dataUrl.split(',')[1], 'base64')
  } finally {
    await browser.close()
  }
}

// The quote tests write to the hosted project, which is production: nothing runs unless the
// target checks pass, and mail must go to the outbox folder, never to a real inbox.
export default async function globalSetup(): Promise<void> {
  assertEnvTestTarget()
  if (process.env.EMAIL_TRANSPORT !== 'outbox')
    throw new Error('EMAIL_TRANSPORT must be outbox for the e2e tests; refusing to send real email')
  await sweepStaleTestRows(createServiceClient(), Date.now())

  mkdirSync(FIXTURES, { recursive: true })
  const files: Record<string, () => Promise<Buffer> | Buffer> = {
    'big.jpg': () => drawJpeg(4032, 3024),
    'small.jpg': () => drawJpeg(800, 600),
    'broken.heic': () => randomBytes(2048),
    'notes.txt': () => Buffer.from('Pick up on Tuesday, side gate.\n'),
  }
  for (const [name, make] of Object.entries(files)) {
    const path = join(FIXTURES, name)
    if (!existsSync(path)) writeFileSync(path, await make())
  }
}
