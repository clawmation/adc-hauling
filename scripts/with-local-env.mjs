// Runs a command with .env.local loaded and the local test defaults filled in for
// anything still unset. The Supabase variables have no defaults: they come from
// .env.local (or the environment) only.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'

const envFile = new URL('../.env.local', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)

const defaults = {
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3100',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  EMAIL_TRANSPORT: 'outbox',
  EMAIL_FROM: 'ADC Hauling <quotes@example.com>',
  OWNER_EMAIL: 'owner@example.com',
  CRON_SECRET: 'local-cron-secret',
  IP_HASH_SALT: 'local-salt',
}
for (const [k, v] of Object.entries(defaults)) process.env[k] ||= v

const [cmd, ...args] = process.argv.slice(2)
const child = spawn(cmd, args, { stdio: 'inherit', env: process.env, shell: process.platform === 'win32' })
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
