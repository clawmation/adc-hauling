import { PHOTO_EXTS, type PhotoExt } from './types'

export const MAX_EDGE = 2000
export const THUMB_EDGE = 400
export const JPEG_QUALITY = 0.82
export const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024
export const MAX_PHOTOS = 10

/** Scales to fit inside a max x max box, keeping the ratio and never upscaling. */
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

const EXT_ALIASES: Record<string, PhotoExt> = { jpeg: 'jpg' }
const MIME_EXTS: Record<string, PhotoExt> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
}

function asExt(s: string): PhotoExt | null {
  const e = EXT_ALIASES[s] ?? s
  return (PHOTO_EXTS as readonly string[]).includes(e) ? (e as PhotoExt) : null
}

/** The stored file type: the file name's extension first, then its MIME type. */
export function extOf(f: { name: string; type: string }): PhotoExt | null {
  const dot = f.name.lastIndexOf('.')
  const fromName = dot >= 0 ? asExt(f.name.slice(dot + 1).toLowerCase()) : null
  return fromName ?? MIME_EXTS[f.type.toLowerCase()] ?? null
}

/** What to do with a file the browser could not decode. */
export function fallbackFor(f: {
  size: number
  name: string
  type: string
}): { kind: 'original'; ext: PhotoExt } | { kind: 'reject'; reason: 'tooBig' | 'notImage' } {
  const ext = extOf(f)
  if (!ext) return { kind: 'reject', reason: 'notImage' }
  if (f.size > MAX_ORIGINAL_BYTES) return { kind: 'reject', reason: 'tooBig' }
  return { kind: 'original', ext }
}

const CONTENT_TYPES: Record<PhotoExt, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  gif: 'image/gif',
}

/** The upload's content type comes from the ext, never from File.type. */
export function contentTypeFor(ext: PhotoExt): string {
  return CONTENT_TYPES[ext]
}

export type SessionError = 'turnstile' | 'rate_limited' | 'expired'

/** The session problem an API status means, or null for any other status. */
export function sessionErrorFor(status: number): SessionError | null {
  if (status === 403) return 'turnstile'
  if (status === 429) return 'rate_limited'
  if (status === 401 || status === 410) return 'expired'
  return null
}

/**
 * storage-js ignores `contentType` for a Blob or File body: it wraps the body in FormData and the
 * part keeps the blob's own type (the browser sends application/octet-stream when that is empty,
 * and the bucket refuses it). So the body itself must carry the right type.
 */
export function withType<T extends Blob>(body: T, contentType: string): Blob {
  return body.type === contentType ? body : body.slice(0, body.size, contentType)
}
