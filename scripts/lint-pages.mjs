// Design check: lints every page listed in design/lint-waivers.json as the running app serves it.
// It starts nothing. Start the app first: npm run build && npm run start -- -p 3100
//
// Each page is saved to .lint/<slug>.html as the server rendered it, with its waivers after <body>:
// - root-relative href/src/srcset point at the app, so images and links resolve from the saved file;
// - stylesheets are saved beside it with their fonts inlined, because the lint reads CSS only from local
//   files and a file:// page may not load fonts from another origin;
// - scripts are dropped, so the lint measures the server-rendered page and not a client app booting
//   from file://.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const BASE = 'http://localhost:3100'
const LINT = join(homedir(), '.claude/skills/gstack/bin/gstack-design-lint')
const OUT = '.lint'
const MAX_WAIVERS = 3

const waivers = JSON.parse(readFileSync('design/lint-waivers.json', 'utf8'))
const problems = []

async function get(url) {
  try {
    return await fetch(url, { redirect: 'manual' })
  } catch {
    console.error(`lint:design: nothing answers at ${BASE}. Start the app first: npm run build && npm run start -- -p 3100`)
    process.exit(1)
  }
}

const absolute = (url) => (url.startsWith('/') && !url.startsWith('//') ? BASE + url : url)
const absolutize = (html) =>
  html
    .replace(/\s(href|src|poster)="([^"]*)"/gi, (_, attr, url) => ` ${attr}="${absolute(url)}"`)
    .replace(/\s(srcset|imagesrcset)="([^"]*)"/gi, (_, attr, list) =>
      ` ${attr}="${list.split(',').map((c) => c.trim().replace(/^\S+/, absolute)).join(', ')}"`)

const sheets = new Map()
async function localSheet(href) {
  if (sheets.has(href)) return sheets.get(href)
  const css = await (await get(href)).text()
  const urls = [...new Set([...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map((m) => m[2]))]
  const resolved = new Map()
  for (const ref of urls) {
    if (ref.startsWith('data:')) continue
    const abs = new URL(ref, href).href
    if (/\.(woff2?|ttf|otf)$/i.test(new URL(abs).pathname)) {
      const font = Buffer.from(await (await get(abs)).arrayBuffer()).toString('base64')
      resolved.set(ref, `data:font/${abs.split('.').pop()};base64,${font}`)
    } else resolved.set(ref, abs)
  }
  const out = css.replace(/url\((['"]?)([^'")]+)\1\)/g, (m, q, ref) => (resolved.has(ref) ? `url(${resolved.get(ref)})` : m))
  const name = `sheet-${sheets.size + 1}.css`
  writeFileSync(join(OUT, name), out)
  sheets.set(href, name)
  return name
}

async function lintCopy(html, claims) {
  let page = absolutize(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<link\b[^>]*>/gi, (tag) => (/\brel="(?:preload|modulepreload)"/i.test(tag) && /\bas="(?:script|font)"/i.test(tag) ? '' : tag))
  for (const tag of page.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/gi) ?? []) {
    const href = /\bhref="([^"]+)"/i.exec(tag)?.[1]
    if (href?.startsWith(BASE)) page = page.replace(tag, tag.replace(href, await localSheet(href)))
  }
  return page.replace(/<body[^>]*>/i, (body) => body + claims.map((w) => `\n<!-- gstack-lint-disable ${w} -->`).join(''))
}

const slug = (path) => (path === '/' ? 'home' : path.slice(1).replaceAll('/', '-'))

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT)
const pages = []
for (const [path, claims] of Object.entries(waivers)) {
  if (claims.length > MAX_WAIVERS) problems.push(`${path} has ${claims.length} waivers; at most ${MAX_WAIVERS}`)
  const res = await get(BASE + path)
  if (res.status !== 200 && res.status !== 404) problems.push(`${path} answered ${res.status}`)
  const file = join(OUT, `${slug(path)}.html`)
  writeFileSync(file, await lintCopy(await res.text(), claims))
  pages.push(file)
}

// the lint skips dot folders it is pointed at, so it gets the pages by name
const passes = [
  ['render', [...pages, '--job', 'hire', '--render']],
  ['static', ['src', '--job', 'hire']],
]
const total = { blocks: 0, ask: 0, waived: 0, polish: 0 }
for (const [name, args] of passes) {
  const run = spawnSync(LINT, args, { encoding: 'utf8' })
  process.stdout.write(run.stdout ?? '')
  process.stderr.write(run.stderr ?? '')
  const summary = /LINT_SUMMARY: blocks=(\d+) ask=(\d+) waived=(\d+) polish=(\d+) render=(.*)/.exec(run.stdout ?? '')
  if (!summary) {
    problems.push(`the ${name} pass printed no summary (exit ${run.status})`)
    continue
  }
  const [, blocks, ask, waived, polish, render] = summary
  total.blocks += +blocks
  total.ask += +ask
  total.waived += +waived
  total.polish += +polish
  if (name === 'render' && render.trim() !== 'ran') problems.push(`the render pass did not run (${render.trim()})`)
  if (run.status !== 0 && +blocks === 0 && +ask === 0) problems.push(`the ${name} pass exited ${run.status}`)
}

for (const p of problems) console.error(`lint:design: ${p}`)
console.log(`lint:design pages=${pages.length} waived=${total.waived} polish=${total.polish} blocks=${total.blocks} ask=${total.ask}`)
process.exit(total.blocks || total.ask || problems.length ? 1 : 0)
