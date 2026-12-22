import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_PHOTO_N, PHOTO_EXTS, type PhotoExt } from '@/lib/photos/types'

export const BUCKET = 'quote-photos'

export type UploadTarget = {
  n: number
  path: string
  token: string
  thumbPath: string | null
  thumbToken: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Every storage path is built here, so nothing outside these checks can name another
// folder or file. Ids are Postgres uuids, which are always lowercase.
function folder(id: string): string {
  if (!UUID.test(id)) throw new Error('photo path: id is not a request id')
  return `quotes/${id}`
}

function photoNumber(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > MAX_PHOTO_N)
    throw new Error(`photo path: photo number must be an integer from 0 to ${MAX_PHOTO_N}`)
  return n
}

export function photoPath(id: string, n: number, ext: PhotoExt): string {
  if (!(PHOTO_EXTS as readonly string[]).includes(ext)) throw new Error('photo path: not a photo type')
  return `${folder(id)}/${photoNumber(n)}.${ext}`
}

export function thumbPath(id: string, n: number): string {
  return `${folder(id)}/${photoNumber(n)}-thumb.jpg`
}

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`)
}

/** Token for one signed upload (valid 2 hours). Upsert lets the browser retry an upload that did land. */
async function uploadToken(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true })
  if (error) fail(`signed upload for ${path}`, error)
  return data.token
}

/** Signed upload tokens for each photo, and for its thumbnail when the browser made one. */
export async function createUploadTargets(
  db: SupabaseClient,
  id: string,
  slots: { n: number; ext: PhotoExt; thumb: boolean }[],
): Promise<UploadTarget[]> {
  // Every path is checked before any URL is signed.
  const paths = slots.map(({ n, ext, thumb }) => ({ n, path: photoPath(id, n, ext), tPath: thumb ? thumbPath(id, n) : null }))
  return Promise.all(
    paths.map(async ({ n, path, tPath }) => {
      const [token, thumbToken] = await Promise.all([uploadToken(db, path), tPath ? uploadToken(db, tPath) : null])
      return { n, path, token, thumbPath: tPath, thumbToken }
    }),
  )
}

/** Object names (like `0.jpg`, `0-thumb.jpg`) in the request's folder. */
export async function listUploaded(db: SupabaseClient, id: string): Promise<Set<string>> {
  const dir = folder(id)
  const { data, error } = await db.storage.from(BUCKET).list(dir, { limit: 1000 })
  if (error) fail(`list ${dir}`, error)
  return new Set(data.map((o) => o.name))
}

export async function signedUrl(db: SupabaseClient, path: string, seconds: number): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, seconds)
  if (error) fail(`signed URL for ${path}`, error)
  return data.signedUrl
}

export async function removePaths(db: SupabaseClient, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await db.storage.from(BUCKET).remove(paths)
  if (error) fail(`remove ${paths.length} files`, error)
}

/** Removes these files (names from listUploaded) from the request's folder, and nothing outside it. */
export async function removeFiles(db: SupabaseClient, id: string, names: string[]): Promise<void> {
  const dir = folder(id)
  for (const name of names)
    if (name === '' || name === '.' || name === '..' || name.includes('/')) throw new Error('photo path: not a file name')
  await removePaths(db, names.map((name) => `${dir}/${name}`))
}

export async function deleteQuoteFolder(db: SupabaseClient, id: string): Promise<void> {
  const names = await listUploaded(db, id)
  await removePaths(db, [...names].map((name) => `${folder(id)}/${name}`))
}

/** Links to several private files by path, good for `seconds`. A file that is missing has no entry. */
export async function signedUrls(db: SupabaseClient, paths: string[], seconds: number): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map()
  const { data, error } = await db.storage.from(BUCKET).createSignedUrls(paths, seconds)
  if (error) throw error
  return new Map(data.flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl]] : [])))
}
