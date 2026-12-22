import { spawn } from 'node:child_process'

const defaults = {
  NEXT_PUBLIC_SITE_URL: 'http://localhost:3100',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  EMAIL_TRANSPORT: 'outbox',
}
const env = { ...process.env }
for (const [k, v] of Object.entries(defaults)) env[k] ??= v

const [cmd, ...args] = process.argv.slice(2)
const child = spawn(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' })
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
