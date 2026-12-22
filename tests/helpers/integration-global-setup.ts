import { createServiceClient } from '@/lib/server/supabase'
import { sweepStaleTestRows } from './sweep'
import { assertEnvTestTarget } from './target-guard'

// Runs once at the start of each integration run, before any test file.
export default async function setup(): Promise<void> {
  assertEnvTestTarget()
  await sweepStaleTestRows(createServiceClient(), Date.now())
}
