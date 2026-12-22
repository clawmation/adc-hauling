import 'client-only'
import { JPEG_QUALITY, MAX_EDGE, THUMB_EDGE, fallbackFor, fitWithin } from './plan'
import { withTimeout } from './queue'
import type { PhotoExt } from './types'

/** A decode that takes longer than this is treated as one the browser can't do. */
export const PREPARE_TIMEOUT_MS = 60_000

export type PreparedPhoto =
  | { kind: 'resized'; full: Blob; thumb: Blob; width: number; height: number }
  | { kind: 'original'; full: File; ext: PhotoExt }
  | { kind: 'rejected'; reason: 'tooBig' | 'notImage' }

function drawJpeg(bitmap: ImageBitmap, size: { width: number; height: number }): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('no canvas'))
  ctx.drawImage(bitmap, 0, 0, size.width, size.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        // Release the pixel buffer now; phones run out of memory on a batch of large photos.
        canvas.width = 0
        canvas.height = 0
        // A null blob means the browser could not encode the picture: treat it as a decode failure.
        if (blob) resolve(blob)
        else reject(new Error('toBlob gave null'))
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
}

type Resized = Extract<PreparedPhoto, { kind: 'resized' }>

async function resize(file: File): Promise<Resized> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const size = fitWithin(bitmap.width, bitmap.height, MAX_EDGE)
    const full = await drawJpeg(bitmap, size)
    const thumb = await drawJpeg(bitmap, fitWithin(bitmap.width, bitmap.height, THUMB_EDGE))
    return { kind: 'resized', full, thumb, ...size }
  } finally {
    bitmap.close()
  }
}

/**
 * Resizes to 2000 px with a 400 px thumbnail, or falls back to the original when the browser
 * can't decode it, or takes over a minute trying.
 */
export async function preparePhoto(
  file: File,
  decode: (f: File) => Promise<Resized> = resize,
  timeoutMs = PREPARE_TIMEOUT_MS,
): Promise<PreparedPhoto> {
  try {
    return await withTimeout(decode(file), timeoutMs)
  } catch {
    const fb = fallbackFor(file)
    return fb.kind === 'original'
      ? { kind: 'original', full: file, ext: fb.ext }
      : { kind: 'rejected', reason: fb.reason }
  }
}
