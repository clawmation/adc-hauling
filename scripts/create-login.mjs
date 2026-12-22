// Creates logins for the site's private pages, or gives existing ones a new password:
//   npm run create-login -- owner   your own login, which sees the real requests
//   npm run create-login -- dev     two demo logins with sample data only: one for the owner's
//                                   pages and one for the business pages, with one new password
//                                   that it makes up and shows once
//   npm run create-login -- dev-links   the same two demo logins, but it prints a one-time link for
//                                   each (good for a day) and whoever opens it picks the password
// For your own login it asks for the email and the password, which is never shown, logged or
// stored here: it goes straight to Supabase.
import { createHash, randomBytes } from 'node:crypto'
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
if (process.argv.length !== 3 || !['owner', 'dev', 'dev-links'].includes(kind)) stop('Usage: npm run create-login -- owner   (or: dev, dev-links)')
if (kind !== 'dev-links' && !process.stdin.isTTY) stop('Run this in a terminal, so only you see the password.')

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
const isDemo = kind !== 'owner'
let email = null
let password = randomBytes(12).toString('hex')
if (!isDemo) {
  email = (await rl.question('Email: ')).trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) stop('That is not an email address.')
  password = await askHidden(`Password (at least ${MIN_PASSWORD} characters, not shown): `)
  if (password.length < MIN_PASSWORD) stop(`Use at least ${MIN_PASSWORD} characters.`)
  if ((await askHidden('Same password again: ')) !== password) stop('The two passwords are different. Nothing was changed.')
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

async function findAuthUser(address) {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const user = data.users.find((u) => u.email === address)
    if (user || data.users.length < 1000) return user ?? null
  }
}

async function saveLogin(address, role, companyId) {
  const existing = await findAuthUser(address)
  if (existing) {
    const { data: user } = await db.from('app_users').select('id, role, is_demo').eq('auth_user_id', existing.id).maybeSingle().throwOnError()
    if (user && (user.role !== role || user.is_demo !== isDemo)) stop(`${address} already has a different kind of login. Use another email.`)
    if (!user && (await rl.question(`${address} is already a Supabase user with no access to this site. Give it a new password and access? Type yes: `)).trim() !== 'yes')
      stop(`${address} was not changed.`)
  }
  let authId = existing?.id
  if (existing) {
    const { error } = await db.auth.admin.updateUserById(existing.id, { password })
    if (error) throw error
  } else {
    const { data, error } = await db.auth.admin.createUser({ email: address, password, email_confirm: true })
    if (error) throw error
    authId = data.user.id
  }
  const { data: user } = await db
    .from('app_users')
    .upsert({ auth_user_id: authId, email: address, role, is_demo: isDemo, company_id: companyId }, { onConflict: 'auth_user_id' })
    .select('id')
    .single()
    .throwOnError()
  // A new password logs out every browser that used the old one.
  await db.from('app_sessions').delete().eq('user_id', user.id).throwOnError()
  console.log(`${existing ? 'New password saved' : 'Login created'}: ${address}, at ${role === 'owner' ? '/admin' : '/account'} on the site.`)
}

/** A one-time link to pick a demo login's password, on the live site. Ends its earlier links. */
async function makeLink(address, role, companyId) {
  const { data: found } = await db.from('app_users').select('role, is_demo').eq('email', address).maybeSingle().throwOnError()
  if (found && (!found.is_demo || found.role !== role)) stop(`${address} already has a different kind of login. Nothing was changed for it.`)
  const { data: user } = await db
    .from('app_users')
    .upsert({ email: address, role, is_demo: true, company_id: companyId }, { onConflict: 'email' })
    .select('id')
    .single()
    .throwOnError()
  const token = randomBytes(32).toString('base64url')
  await db.from('login_links').delete().eq('user_id', user.id).throwOnError()
  await db
    .from('login_links')
    .insert({ token_hash: createHash('sha256').update(token).digest('hex'), user_id: user.id, expires_at: new Date(Date.now() + 86_400_000).toISOString() })
    .throwOnError()
  console.log(`${address}\n  https://www.adchauling.com/account/password#${token}`)
}

try {
  if (kind === 'dev-links') {
    const companyId = await seedDemo(db)
    await makeLink('demo-owner@adchauling.com', 'owner', null)
    await makeLink('demo-business@adchauling.com', 'customer', companyId)
  } else if (isDemo) {
    const companyId = await seedDemo(db)
    // On the business's own domain, so the addresses can't belong to anyone else. Nothing is ever sent to them.
    await saveLogin('demo-owner@adchauling.com', 'owner', null)
    await saveLogin('demo-business@adchauling.com', 'customer', companyId)
    console.log(`\nPassword for both: ${password}\nIt is shown only this once. Run the command again for a new one.`)
  } else {
    await saveLogin(email, 'owner', null)
  }
  rl.close()
} catch (e) {
  stop(`Could not finish: ${e.message ?? e}`)
}
