import { existsSync, readFileSync } from 'node:fs'

/** The project ref in a hosted Supabase URL (`https://<ref>.supabase.co`), or null for anything else. */
export function refFromUrl(url: string | undefined): string | null {
  if (!url) return null
  try {
    return /^([a-z0-9]+)\.supabase\.co$/.exec(new URL(url).hostname)?.[1] ?? null
  } catch {
    return null
  }
}

/**
 * Integration tests write to a real hosted project. Throws unless the project named for
 * tests, the project in the URL and the project the CLI is linked to are the same one.
 * Messages name where each value comes from, never the value.
 */
export function assertTestTarget(t: {
  testProject: string | undefined
  url: string | undefined
  linkedRef: string | undefined
}): void {
  const want = t.testProject?.trim()
  if (!want) throw new Error('SUPABASE_TEST_PROJECT is not set; refusing to touch a database')
  if (refFromUrl(t.url) !== want)
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not the SUPABASE_TEST_PROJECT project; refusing to touch a database')
  if (t.linkedRef?.trim() !== want)
    throw new Error('supabase/.temp/project-ref is not the SUPABASE_TEST_PROJECT project; refusing to touch a database')
}

/** assertTestTarget on this process's environment and the CLI's linked project. */
export function assertEnvTestTarget(): void {
  const linkedRefFile = new URL('../../supabase/.temp/project-ref', import.meta.url)
  assertTestTarget({
    testProject: process.env.SUPABASE_TEST_PROJECT,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    linkedRef: existsSync(linkedRefFile) ? readFileSync(linkedRefFile, 'utf8') : undefined,
  })
}
