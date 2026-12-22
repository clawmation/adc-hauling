import { randomBytes } from 'node:crypto'
import { onTestFinished } from 'vitest'
import { BUCKET, createUploadTargets, listUploaded } from '@/lib/server/photo-storage'
import { createQuote, getQuote, hitRateLimit } from '@/lib/server/quotes-repo'
import { anon, db, marker, newQuote, track } from '../helpers/db'
import { sweepStaleTestRows } from '../helpers/sweep'

const HOUR = 3_600_000
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64')

const rateLimitRows = async (ipHash: string) =>
  (await db.from('rate_limits').select('ip_hash').eq('ip_hash', ipHash).throwOnError()).data

test('the sweep deletes test rows over an hour old, with their photos, and keeps the rest', async () => {
  const now = Date.now()
  // A marker as a run killed two hours ago would have left it.
  const stale = `test-${now - 2 * HOUR}-${randomBytes(4).toString('hex')}`
  const staleIp = `${stale}:ip`
  onTestFinished(async () => {
    await db.from('rate_limits').delete().eq('ip_hash', staleIp).throwOnError()
  })
  const { id: staleId } = await createQuote(db, { locale: 'en', kind: 'home', tokenHash: `${stale}:token`, ipHash: `${stale}:quote` })
  track(staleId)
  const [target] = await createUploadTargets(db, staleId, [{ n: 0, ext: 'jpg', thumb: false }])
  expect((await anon.storage.from(BUCKET).uploadToSignedUrl(target.path, target.token, JPEG, { contentType: 'image/jpeg' })).error).toBeNull()
  // Its window is far in the future: the age comes from the marker, not the window.
  await hitRateLimit(db, staleIp, new Date('2999-01-01T00:00:00Z'))

  // This run's rows, including a backdated one, are not over an hour old by their marker.
  const freshId = await newQuote()
  await db.from('quote_requests').update({ created_at: '2000-01-01T00:00:00Z' }).eq('id', freshId).throwOnError()
  await hitRateLimit(db, `${marker}:ip`, new Date('2000-01-01T00:00:00Z'))

  await sweepStaleTestRows(db, now)

  expect(await getQuote(db, staleId)).toBeNull()
  expect(await listUploaded(db, staleId)).toEqual(new Set())
  expect(await rateLimitRows(staleIp)).toEqual([])
  expect(await getQuote(db, freshId)).not.toBeNull()
  expect(await rateLimitRows(`${marker}:ip`)).toHaveLength(1)
})
