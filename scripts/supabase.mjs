// Runs the Supabase CLI for this project with the access token from .env.local, so the
// global `supabase login` (a different account) is never used.
//   node scripts/supabase.mjs <supabase arguments>
// Runs only the commands scripts/supabase-args.mjs allows. Refuses to run without the
// token, or when the linked project is not the one in NEXT_PUBLIC_SUPABASE_URL.
// Messages never print either value.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkArgs } from './supabase-args.mjs'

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
const urlRef = refFromUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)
const check = checkArgs(args, urlRef)
if (!check.ok) refuse(check.reason)

if (!process.env.SUPABASE_ACCESS_TOKEN) refuse('SUPABASE_ACCESS_TOKEN is not set. Add it to .env.local.')

// `link` creates the link; checkArgs already tied its ref to the URL.
if (check.command !== 'link') {
  const linkedRef = existsSync(refFile) ? readFileSync(refFile, 'utf8').trim() : ''
  if (!linkedRef) refuse('no linked project (supabase/.temp/project-ref is missing).')
  if (linkedRef !== urlRef)
    refuse('the project in supabase/.temp/project-ref is not the one in NEXT_PUBLIC_SUPABASE_URL.')
}

const child = spawn('supabase', args, { stdio: 'inherit', cwd: root, env: process.env, shell: process.platform === 'win32' })
child.on('error', (e) => {
  console.error(`scripts/supabase.mjs: could not start the supabase CLI: ${e.code === 'ENOENT' ? 'it is not installed or not on PATH' : e.message}`)
  process.exit(1)
})
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
