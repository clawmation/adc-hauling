// Creates a login for the site's private pages, or gives an existing one a new password:
//   npm run create-login -- owner   your own login, which sees the real requests
//   npm run create-login -- dev     a demo login, which sees sample data only
// It asks for the email and the password. The password is never shown, logged or stored here:
// it goes straight to Supabase.
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { createClient } from '@supabase/supabase-js'
import { seedDemo } from './demo-data.mjs'

const MIN_PASSWORD = 10

function stop(message) {
  console.error(message)
  process.exit(1)
}

const kind = process.argv[2]
if (process.argv.length !== 3 || !['owner', 'dev'].includes(kind)) stop('Usage: npm run create-login -- owner   (or: dev)')
if (!process.stdin.isTTY) stop('Run this in a terminal, so you can type the password.')

const envFile = new URL('../.env.local', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key } = process.env
if (!url || !key) stop('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be in .env.local.')

let hidden = false
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk)
    done()
  },
})
const rl = createInterface({ input: process.stdin, output, terminal: true })
async function askHidden(question) {
  process.stdout.write(question)
  hidden = true
  const answer = await rl.question('')
  hidden = false
  process.stdout.write('\n')
  return answer
}

console.log(`This changes the live database (${new URL(url).hostname}).`)
const email = (await rl.question('Email: ')).trim().toLowerCase()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) stop('That is not an email address.')
const password = await askHidden(`Password (at least ${MIN_PASSWORD} characters, not shown): `)
if (password.length < MIN_PASSWORD) stop(`Use at least ${MIN_PASSWORD} characters.`)
if ((await askHidden('Same password again: ')) !== password) stop('The two passwords are different. Nothing was changed.')

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

async function findAuthUser() {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const user = data.users.find((u) => u.email === email)
    if (user || data.users.length < 1000) return user ?? null
  }
}

try {
  const isDemo = kind === 'dev'
  const existing = await findAuthUser()
  if (existing) {
    const { data: user } = await db.from('app_users').select('id, role, is_demo').eq('auth_user_id', existing.id).maybeSingle().throwOnError()
    if (user && (user.role !== 'owner' || user.is_demo !== isDemo)) stop('That email already has a different kind of login. Use another email. Nothing was changed.')
    if (!user && (await rl.question('That email is already a Supabase user with no access to this site. Give it a new password and access? Type yes: ')).trim() !== 'yes')
      stop('Nothing was changed.')
  }
  rl.close()
  const companyId = isDemo ? await seedDemo(db) : null

  let authId = existing?.id
  if (existing) {
    const { error } = await db.auth.admin.updateUserById(existing.id, { password })
    if (error) throw error
  } else {
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    authId = data.user.id
  }
  const { data: user } = await db
    .from('app_users')
    .upsert({ auth_user_id: authId, email, role: 'owner', is_demo: isDemo, company_id: companyId }, { onConflict: 'auth_user_id' })
    .select('id')
    .single()
    .throwOnError()
  // A new password logs out every browser that used the old one.
  await db.from('app_sessions').delete().eq('user_id', user.id).throwOnError()
  console.log(`${existing ? 'New password saved' : 'Login created'} for ${email}. Log in at /admin on the site.`)
} catch (e) {
  stop(`Could not finish: ${e.message ?? e}`)
}
