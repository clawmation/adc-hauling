// Runs the Supabase CLI for this project with the access token from .env.local, so the
// global `supabase login` (a different account) is never used.
//   node scripts/supabase.mjs <supabase arguments>
// Refuses to run without the token, or when the linked project is not the one in
// NEXT_PUBLIC_SUPABASE_URL. Messages never print either value.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const envFile = new URL('../.env.local', import.meta.url)
const refFile = new URL('../supabase/.temp/project-ref', import.meta.url)

function refuse(reason) {
  console.error(`scripts/supabase.mjs: refusing to run: ${reason}`)
  process.exit(1)
}

function refFromUrl(url) {
  try {
    return /^([a-z0-9]+)\.supabase\.co$/.exec(new URL(url).hostname)?.[1] ?? null
  } catch {
    return null
  }
}

if (existsSync(envFile)) process.loadEnvFile(envFile)

const args = process.argv.slice(2)
if (args[0] === 'login' || args[0] === 'logout')
  refuse('this project authenticates with SUPABASE_ACCESS_TOKEN; do not log the CLI in or out.')
if (args[0] === 'db' && args[1] === 'reset') refuse('`db reset` would wipe the production database.')

if (!process.env.SUPABASE_ACCESS_TOKEN) refuse('SUPABASE_ACCESS_TOKEN is not set. Add it to .env.local.')

const linkedRef = existsSync(refFile) ? readFileSync(refFile, 'utf8').trim() : ''
if (!linkedRef) refuse('no linked project (supabase/.temp/project-ref is missing).')
if (linkedRef !== refFromUrl(process.env.NEXT_PUBLIC_SUPABASE_URL))
  refuse('the project in supabase/.temp/project-ref is not the one in NEXT_PUBLIC_SUPABASE_URL.')

const child = spawn('supabase', args, { stdio: 'inherit', cwd: root, env: process.env, shell: process.platform === 'win32' })
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
