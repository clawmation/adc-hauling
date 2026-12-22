// Which Supabase CLI calls scripts/supabase.mjs lets through. The linked project is
// production, so this is an allowlist: anything not matched below is refused.
//
// Allowed, with `--debug` accepted anywhere:
//   db push [--dry-run] [--include-all]
//   migration list
//   migration new <name>
//   link --project-ref <ref>      (ref must be the one in NEXT_PUBLIC_SUPABASE_URL)
//   --version | -v | --help | -h
// Other global flags are refused; `--workdir` could point the CLI at another project's link.

const BANNED = new Set(['login', 'logout', 'reset', 'delete', 'rm', 'repair', 'config'])
const PUSH_FLAGS = new Set(['--dry-run', '--include-all'])
const INFO = new Set(['--version', '-v', '--help', '-h'])

/**
 * @param {string[]} args CLI arguments, without `supabase` itself
 * @param {string | null} urlRef project ref from NEXT_PUBLIC_SUPABASE_URL
 * @returns {{ ok: true, command: 'db push' | 'migration list' | 'migration new' | 'link' | 'info' } | { ok: false, reason: string }}
 */
export function checkArgs(args, urlRef) {
  const banned = args.find((a) => BANNED.has(a))
  if (banned) return { ok: false, reason: `\`${banned}\` is never allowed against this project.` }

  const rest = args.filter((a) => a !== '--debug')
  const [a, b, ...more] = rest

  if (rest.length === 1 && INFO.has(a)) return { ok: true, command: 'info' }
  if (a === 'db' && b === 'push' && more.every((f) => PUSH_FLAGS.has(f))) return { ok: true, command: 'db push' }
  if (a === 'migration' && b === 'list' && more.length === 0) return { ok: true, command: 'migration list' }
  if (a === 'migration' && b === 'new' && more.length === 1 && /^[a-z0-9_]+$/.test(more[0]))
    return { ok: true, command: 'migration new' }
  if (a === 'link') {
    const prefix = '--project-ref='
    let ref = null
    if (b === '--project-ref' && more.length === 1) ref = more[0]
    else if (b?.startsWith(prefix) && more.length === 0) ref = b.slice(prefix.length)
    if (ref && ref === urlRef) return { ok: true, command: 'link' }
    return { ok: false, reason: 'only `link --project-ref <ref>` with the project in NEXT_PUBLIC_SUPABASE_URL is allowed.' }
  }
  return {
    ok: false,
    reason: 'only `db push [--dry-run] [--include-all]`, `migration list`, `migration new <name>`, `link --project-ref <ref>`, `--version` and `--help` are allowed (plus `--debug`).',
  }
}
