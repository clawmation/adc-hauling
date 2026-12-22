import en from '@/i18n/dictionaries/en.json'
import vi from '@/i18n/dictionaries/vi.json'

type Tree = { [key: string]: string | Tree }

function keyPaths(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree)
    .flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keyPaths(v, `${prefix}${k}.`)))
    .sort()
}

function leaves(tree: Tree): unknown[] {
  return Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : leaves(v)))
}

test('en and vi have the same keys', () => {
  expect(keyPaths(vi)).toEqual(keyPaths(en))
})
test('no empty strings and no dashes', () => {
  for (const tree of [en, vi]) {
    const all = leaves(tree)
    expect(all.length).toBeGreaterThan(0)
    for (const v of all) {
      expect(typeof v).toBe('string')
      expect((v as string).trim()).not.toBe('')
      expect(v as string).not.toMatch(/[—–]/)
    }
  }
})
