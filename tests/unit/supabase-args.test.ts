// Pure checks of the wrapper's allowlist. Nothing here runs the CLI.
import { checkArgs } from '../../scripts/supabase-args.mjs'

const REF = 'abcref'
const allowed = (args: string[]) => checkArgs(args, REF).ok

test('allows the commands this project needs', () => {
  for (const args of [
    ['db', 'push'],
    ['db', 'push', '--dry-run'],
    ['db', 'push', '--include-all', '--dry-run'],
    ['--debug', 'db', 'push'],
    ['db', 'push', '--debug', '--dry-run'],
    ['migration', 'list'],
    ['migration', 'new', 'add_quote_index'],
    ['link', '--project-ref', REF],
    ['link', `--project-ref=${REF}`],
    ['--version'],
    ['-v'],
    ['--help'],
  ])
    expect(allowed(args), args.join(' ')).toBe(true)
  expect(checkArgs(['link', '--project-ref', REF], REF)).toEqual({ ok: true, command: 'link' })
  expect(checkArgs(['db', 'push'], REF)).toEqual({ ok: true, command: 'db push' })
})

test('refuses global flags placed before a banned command', () => {
  for (const args of [
    ['--debug', 'login'],
    ['--workdir', '.', 'logout'],
    ['--workdir=.', 'login'],
    ['--debug', 'db', 'reset', '--linked'],
    ['--debug', '--debug', 'db', 'reset'],
  ])
    expect(allowed(args), args.join(' ')).toBe(false)
})

test('refuses destructive commands', () => {
  for (const args of [
    ['login'],
    ['logout'],
    ['db', 'reset'],
    ['db', 'reset', '--linked'],
    ['projects', 'delete', REF],
    ['storage', 'rm', '-r', 'ss:///quote-photos/quotes'],
    ['migration', 'repair', '--status', 'reverted', '20261221000000'],
    ['config', 'push'],
    ['db', 'push', '--include-all', 'reset'],
    ['migration', 'new', 'reset'],
  ])
    expect(allowed(args), args.join(' ')).toBe(false)
})

test('refuses anything outside the allowlist', () => {
  for (const args of [
    [],
    ['--debug'],
    ['db', 'pull'],
    ['db', 'push', '--db-url', 'postgresql://elsewhere'],
    ['db', 'push', '--workdir', '/tmp/other'],
    ['db', 'push', '--include-seed'],
    ['migration', 'list', '--linked', 'extra'],
    ['migration', 'new'],
    ['migration', 'new', '--help'],
    ['migration', 'new', 'a;b'],
    ['link'],
    ['link', '--project-ref', 'otherref'],
    ['link', '--project-ref=otherref'],
    ['link', '--project-ref', REF, '--password', 'x'],
    ['--version', 'db', 'push'],
    ['functions', 'deploy'],
    ['secrets', 'set', 'A=1'],
  ])
    expect(allowed(args), args.join(' ')).toBe(false)
  expect(checkArgs(['link', '--project-ref', REF], null).ok).toBe(false)
})

test('refusals give a reason that names no project ref', () => {
  const r = checkArgs(['link', '--project-ref', 'otherref'], REF)
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.reason).not.toMatch(/abcref|otherref/)
})
