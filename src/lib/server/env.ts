import 'server-only'

/** Server environment variables the app reads; `.env.example` documents each one. */
export type EnvName =
  | 'NEXT_PUBLIC_SUPABASE_URL'
  | 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'
  | 'SUPABASE_SECRET_KEY'
  | 'EMAIL_TRANSPORT'
  | 'RESEND_API_KEY'
  | 'EMAIL_FROM'
  | 'OWNER_EMAIL'
  | 'CRON_SECRET'
  | 'HEARTBEAT_URL'
  | 'IP_HASH_SALT'

/** The variable's value. Throws, naming the variable but never a value, when it is unset or empty. */
export function requireEnv(name: EnvName): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing environment variable ${name}`)
  return value
}

/** The variable's value, or null when it is unset or empty. */
export function optionalEnv(name: EnvName): string | null {
  return process.env[name] || null
}
