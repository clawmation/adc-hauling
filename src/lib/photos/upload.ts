import 'client-only'
import type { UploadTarget } from '@/lib/server/photo-storage'
import { getBrowserSupabase } from '@/lib/supabase-browser'
import { contentTypeFor, withType } from './plan'
import type { PreparedPhoto } from './prepare'

const BUCKET = 'quote-photos'

async function put(path: string, token: string, body: Blob, contentType: string): Promise<void> {
  // The server signs these URLs with upsert on, so a retry may overwrite a half-finished upload.
  const { error } = await getBrowserSupabase()
    .storage.from(BUCKET)
    .uploadToSignedUrl(path, token, withType(body, contentType), { contentType, upsert: true })
  if (error) throw new Error(error.message)
}

/** Uploads the full photo, then its thumbnail when there is one, to the slot the server signed. */
export async function uploadPrepared(target: UploadTarget, p: PreparedPhoto): Promise<void> {
  if (p.kind === 'rejected') throw new Error('a rejected photo has nothing to upload')
  if (p.kind === 'original') {
    await put(target.path, target.token, p.full, contentTypeFor(p.ext))
    return
  }
  await put(target.path, target.token, p.full, contentTypeFor('jpg'))
  if (target.thumbPath && target.thumbToken) {
    await put(target.thumbPath, target.thumbToken, p.thumb, contentTypeFor('jpg'))
  }
}
