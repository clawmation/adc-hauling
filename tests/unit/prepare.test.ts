import { preparePhoto } from '@/lib/photos/prepare'

const heic = new File([new Uint8Array(2048)], 'IMG_1.HEIC', { type: '' })
const txt = new File(['notes'], 'notes.txt', { type: 'text/plain' })

test('a decode that never finishes falls back to the original', async () => {
  const hang = () => new Promise<never>(() => {})
  await expect(preparePhoto(heic, hang, 20)).resolves.toEqual({ kind: 'original', full: heic, ext: 'heic' })
  await expect(preparePhoto(txt, hang, 20)).resolves.toEqual({ kind: 'rejected', reason: 'notImage' })
})

test('a decode that fails falls back to the original', async () => {
  const fail = () => Promise.reject(new Error('cannot decode'))
  await expect(preparePhoto(heic, fail, 1000)).resolves.toEqual({ kind: 'original', full: heic, ext: 'heic' })
})

test('a decode that finishes in time is used as is', async () => {
  const full = new Blob(['f'])
  const thumb = new Blob(['t'])
  const decoded = { kind: 'resized' as const, full, thumb, width: 2000, height: 1500 }
  await expect(preparePhoto(heic, async () => decoded, 1000)).resolves.toBe(decoded)
})
