import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, test } from 'vitest'
import { PHOTO_EXTS, type PhotoExt } from '@/lib/photos/types'
import { createUploadTargets, deleteQuoteFolder, listUploaded, photoPath, removeFiles, thumbPath } from '@/lib/server/photo-storage'

const id = '0b7e5c1a-3f2d-4e8b-9a6c-1d2e3f4a5b6c'
// Any storage call would throw on this; the path checks must fail first.
const noDb = {} as SupabaseClient

const badIds = ['', 'nope', '../x', `${id}/..`, id.toUpperCase(), `${id} `, `quotes/${id}`, '0b7e5c1a3f2d4e8b9a6c1d2e3f4a5b6c']
const badNs = [-1, 30, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1' as unknown as number]
const badExts = ['svg', 'JPG', 'jpg/../x', '', 'html'] as unknown as PhotoExt[]

describe('photo paths', () => {
  test('build the documented paths', () => {
    expect(photoPath(id, 0, 'jpg')).toBe(`quotes/${id}/0.jpg`)
    expect(photoPath(id, 29, 'heic')).toBe(`quotes/${id}/29.heic`)
    expect(thumbPath(id, 3)).toBe(`quotes/${id}/3-thumb.jpg`)
    for (const ext of PHOTO_EXTS) expect(photoPath(id, 1, ext)).toBe(`quotes/${id}/1.${ext}`)
  })

  test('throw unless the id is a uuid', () => {
    for (const bad of badIds) {
      expect(() => photoPath(bad, 0, 'jpg'), bad).toThrow()
      expect(() => thumbPath(bad, 0), bad).toThrow()
    }
  })

  test('throw unless n is an integer from 0 to 29', () => {
    for (const n of badNs) {
      expect(() => photoPath(id, n, 'jpg'), String(n)).toThrow()
      expect(() => thumbPath(id, n), String(n)).toThrow()
    }
  })

  test('throw unless ext is a photo type', () => {
    for (const ext of badExts) expect(() => photoPath(id, 0, ext), String(ext)).toThrow()
  })

  test('the folder checks its id before any storage call', async () => {
    for (const bad of badIds) {
      await expect(listUploaded(noDb, bad), bad).rejects.toThrow(/not a request id/)
      await expect(deleteQuoteFolder(noDb, bad), bad).rejects.toThrow(/not a request id/)
    }
  })

  test('removeFiles names only files directly in the request folder', async () => {
    await expect(removeFiles(noDb, id, [])).resolves.toBeUndefined()
    for (const bad of badIds) await expect(removeFiles(noDb, bad, ['0.jpg']), bad).rejects.toThrow(/not a request id/)
    for (const name of ['', '.', '..', 'a/b', '../0.jpg', `../../quotes/${id}/0.jpg`])
      await expect(removeFiles(noDb, id, ['0.jpg', name]), name).rejects.toThrow(/not a file name/)
  })

  test('upload targets check every slot before any storage call', async () => {
    await expect(createUploadTargets(noDb, id, [{ n: 30, ext: 'jpg', thumb: true }])).rejects.toThrow(/photo number/)
    const mixed = [{ n: 0, ext: 'jpg' as const, thumb: true }, { n: 1, ext: 'svg' as PhotoExt, thumb: false }]
    await expect(createUploadTargets(noDb, id, mixed)).rejects.toThrow(/not a photo type/)
    await expect(createUploadTargets(noDb, 'nope', [{ n: 0, ext: 'jpg', thumb: false }])).rejects.toThrow(/not a request id/)
  })
})
