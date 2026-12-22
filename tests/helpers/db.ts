import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { afterAll, afterEach } from 'vitest'
import { deleteQuoteFolder } from '@/lib/server/photo-storage'
import { createQuote } from '@/lib/server/quotes-repo'
import { createServiceClient } from '@/lib/server/supabase'
import { assertTestTarget } from './target-guard'

// Integration tests run against the hosted project, which is production. Nothing here
// touches it unless SUPABASE_TEST_PROJECT, NEXT_PUBLIC_SUPABASE_URL and the linked CLI
// project all agree. Tests never reset or truncate: each run deletes only what it made.
const linkedRefFile = new URL('../../supabase/.temp/project-ref', import.meta.url)
assertTestTarget({
  testProject: process.env.SUPABASE_TEST_PROJECT,
  url: process.env.NEXT_PUBLIC_SUPABASE_URL,
  linkedRef: existsSync(linkedRefFile) ? readFileSync(linkedRefFile, 'utf8') : undefined,
})

/** Unique to this test file's run. Every row a test creates carries it, e.g. `ipHash: ${marker}:ip1`. */
export const marker = `test-${Date.now()}-${randomBytes(4).toString('hex')}`

/** Service client (secret key), as the server uses. */
export const db = createServiceClient()

/** Publishable-key client, as a browser has. */
export const anon = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const quoteIds = new Set<string>()

/** Records a quote id made outside `newQuote` so cleanup deletes it. Returns the id. */
export function track(id: string): string {
  quoteIds.add(id)
  return id
}

/** Creates an `uploading` quote that carries the marker and is deleted after the test. */
export async function newQuote(over: Partial<Parameters<typeof createQuote>[1]> = {}): Promise<string> {
  const { id } = await createQuote(db, {
    locale: 'en',
    kind: 'home',
    tokenHash: `${marker}:token`,
    ipHash: `${marker}:quote`,
    ...over,
  })
  return track(id)
}

/** Deletes exactly what this run made: tracked quotes with their photo folders, and the marker's rate-limit rows. */
export async function cleanup(): Promise<void> {
  const ids = [...quoteIds]
  for (const id of ids) await deleteQuoteFolder(db, id)
  if (ids.length > 0) await db.from('quote_requests').delete().in('id', ids).throwOnError()
  await db.from('rate_limits').delete().like('ip_hash', `${marker}:%`).throwOnError()
  for (const id of ids) quoteIds.delete(id)
}

// Registered here so every test file that imports the helper cleans up, even when a test fails.
afterEach(cleanup)
afterAll(cleanup)
