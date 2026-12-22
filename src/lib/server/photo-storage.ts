import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PhotoExt } from '@/lib/photos/types'

export const BUCKET = 'quote-photos'

export type UploadTarget = {
  n: number
  path: string
  token: string
  thumbPath: string | null
  thumbToken: string | null
}

export const photoPath = (id: string, n: number, ext: PhotoExt) => `quotes/${id}/${n}.${ext}`
export const thumbPath = (id: string, n: number) => `quotes/${id}/${n}-thumb.jpg`
const folder = (id: string) => `quotes/${id}`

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
  return Promise.all(
    slots.map(async ({ n, ext, thumb }) => {
      const path = photoPath(id, n, ext)
      const tPath = thumb ? thumbPath(id, n) : null
      const [token, thumbToken] = await Promise.all([uploadToken(db, path), tPath ? uploadToken(db, tPath) : null])
      return { n, path, token, thumbPath: tPath, thumbToken }
    }),
  )
}

/** Object names (like `0.jpg`, `0-thumb.jpg`) in the request's folder. */
export async function listUploaded(db: SupabaseClient, id: string): Promise<Set<string>> {
  const { data, error } = await db.storage.from(BUCKET).list(folder(id), { limit: 1000 })
  if (error) fail(`list ${folder(id)}`, error)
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

export async function deleteQuoteFolder(db: SupabaseClient, id: string): Promise<void> {
  const names = await listUploaded(db, id)
  await removePaths(db, [...names].map((name) => `${folder(id)}/${name}`))
}
