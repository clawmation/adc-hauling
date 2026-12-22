import en from '@/i18n/dictionaries/en.json'
import es from '@/i18n/dictionaries/es.json'
import vi from '@/i18n/dictionaries/vi.json'
import { MESSAGE_KEYS } from '@/lib/validation/quote'

type Tree = { [key: string]: string | Tree }

function keyPaths(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree)
    .flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keyPaths(v, `${prefix}${k}.`)))
    .sort()
}

function leaves(tree: Tree): unknown[] {
  return Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : leaves(v)))
}

test('every language has the same keys', () => {
  for (const tree of [es, vi]) expect(keyPaths(tree)).toEqual(keyPaths(en))
})
test('no empty strings and no dashes', () => {
  for (const tree of [en, es, vi]) {
    const all = leaves(tree)
    expect(all.length).toBeGreaterThan(0)
    for (const v of all) {
      expect(typeof v).toBe('string')
      expect((v as string).trim()).not.toBe('')
      expect(v as string).not.toMatch(/[—–]/)
    }
  }
})
test('formErrors has a message for every validation key, and nothing else', () => {
  for (const tree of [en, es, vi]) expect(Object.keys(tree.formErrors).sort()).toEqual([...MESSAGE_KEYS].sort())
})
test('the quote messages that name the phone or a count have the placeholder', () => {
  for (const tree of [en, es, vi]) {
    for (const k of ['expired', 'blocked', 'network'] as const) expect(tree.quote[k]).toContain('{phone}')
    expect(tree.quote.waiting).toContain('{count}')
    expect(tree.quote.photos.ignored).toContain('{count}')
  }
})
