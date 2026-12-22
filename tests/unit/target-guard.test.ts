import { assertTestTarget, refFromUrl } from '../helpers/target-guard'

const ok = { testProject: 'abcref', url: 'https://abcref.supabase.co', linkedRef: 'abcref\n' }

test('refFromUrl reads hosted project refs only', () => {
  expect(refFromUrl('https://abcref.supabase.co')).toBe('abcref')
  expect(refFromUrl('https://abcref.supabase.co/rest/v1')).toBe('abcref')
  expect(refFromUrl('http://127.0.0.1:54321')).toBeNull()
  expect(refFromUrl('https://abcref.supabase.co.evil.test')).toBeNull()
  expect(refFromUrl('not a url')).toBeNull()
  expect(refFromUrl(undefined)).toBeNull()
})

test('test target guard passes only when all three projects agree', () => {
  expect(() => assertTestTarget(ok)).not.toThrow()
  expect(() => assertTestTarget({ ...ok, testProject: undefined })).toThrow(/SUPABASE_TEST_PROJECT is not set/)
  expect(() => assertTestTarget({ ...ok, testProject: ' ' })).toThrow(/SUPABASE_TEST_PROJECT is not set/)
  expect(() => assertTestTarget({ ...ok, url: 'https://other.supabase.co' })).toThrow(/NEXT_PUBLIC_SUPABASE_URL/)
  expect(() => assertTestTarget({ ...ok, url: undefined })).toThrow(/NEXT_PUBLIC_SUPABASE_URL/)
  expect(() => assertTestTarget({ ...ok, linkedRef: 'other' })).toThrow(/project-ref/)
  expect(() => assertTestTarget({ ...ok, linkedRef: undefined })).toThrow(/project-ref/)
})

test('guard messages never contain the refs', () => {
  for (const bad of [{ ...ok, url: 'https://other.supabase.co' }, { ...ok, linkedRef: 'other' }]) {
    let message = ''
    try {
      assertTestTarget(bad)
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).not.toBe('')
    expect(message).not.toMatch(/abcref|other/)
  }
})
