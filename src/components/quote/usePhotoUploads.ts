'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Locale } from '@/i18n/locales'
import type { PhotoExt } from '@/lib/photos/types'
import { MAX_PHOTOS, sessionErrorFor, type SessionError } from '@/lib/photos/plan'
import { preparePhoto, type PreparedPhoto } from '@/lib/photos/prepare'
import { createLimiter, singleFlight, withTimeout } from '@/lib/photos/queue'
import { uploadPrepared } from '@/lib/photos/upload'
import type { UploadTarget } from '@/lib/server/photo-storage'
import type { PhotoManifestEntry } from '@/lib/validation/quote'

export type PhotoItem = {
  id: string
  name: string
  previewUrl: string | null
  status: 'preparing' | 'uploading' | 'done' | 'failed' | 'rejected'
  error: 'tooBig' | 'notImage' | 'upload' | null
  n: number | null
}

type Session = { quoteId: string; submitToken: string }

/** What the hook keeps for each photo besides what it shows. */
type Record = {
  file: File
  prepared: PreparedPhoto | null
  target: UploadTarget | null
}

const POST_TIMEOUT_MS = 30_000
const TURNSTILE_TIMEOUT_MS = 60_000

class SessionFailure extends Error {}

async function post(body: unknown): Promise<{ status: number; json: unknown }> {
  const res = await fetch('/api/quotes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(POST_TIMEOUT_MS),
  })
  const json: unknown = await res.json().catch(() => null)
  return { status: res.status, json }
}

export function usePhotoUploads(o: {
  form: 'quote' | 'business_account'
  locale: Locale
  getTurnstileToken: () => Promise<string>
}) {
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [sessionError, setSessionError] = useState<SessionError | null>(null)

  const itemsRef = useRef<PhotoItem[]>([])
  const records = useRef(new Map<string, Record>())
  const limit = useRef(createLimiter(3))
  const session = useRef<Session | null>(null)
  const inFlight = useRef(new Set<string>())
  // Set when a session start or a `more` call fails; photos then fail fast until an explicit retry.
  const latched = useRef(false)
  const optionsRef = useRef(o)
  useEffect(() => {
    optionsRef.current = o
  })

  const update = useCallback((id: string, patch: Partial<PhotoItem>) => {
    itemsRef.current = itemsRef.current.map((p) => (p.id === id ? { ...p, ...patch } : p))
    setPhotos(itemsRef.current)
  }, [])

  // Built on first use, inside a callback, so no ref is read while rendering.
  const startSession = useRef<(() => Promise<Session>) | null>(null)
  const makeStart = () =>
    singleFlight(async (): Promise<Session> => {
      if (session.current) return session.current
      const { form, locale, getTurnstileToken } = optionsRef.current
      try {
        // A Turnstile token works once, so every attempt asks for a fresh one.
        const turnstileToken = await withTimeout(getTurnstileToken(), TURNSTILE_TIMEOUT_MS)
        const { status, json } = await post({ action: 'start', form, locale, turnstileToken, website: '', photos: [] })
        if (status !== 200) {
          const e = sessionErrorFor(status)
          if (e) setSessionError(e)
          throw new SessionFailure(`start failed: ${status}`)
        }
        const { quoteId, submitToken } = json as Session
        session.current = { quoteId, submitToken }
        return session.current
      } catch (e) {
        latched.current = true
        throw e
      }
    })
  const ensureSession = useCallback((): Promise<Session> => {
    if (session.current) return Promise.resolve(session.current)
    startSession.current ??= makeStart()
    return startSession.current()
  }, [])

  const reserveSlot = useCallback(
    async (s: Session, ext: PhotoExt, thumb: boolean): Promise<UploadTarget> => {
      const { status, json } = await post({
        action: 'more',
        quoteId: s.quoteId,
        submitToken: s.submitToken,
        photos: [{ ext, thumb }],
      })
      if (status !== 200) {
        const e = sessionErrorFor(status)
        if (e) {
          setSessionError(e)
          latched.current = true
        }
        throw new SessionFailure(`more failed: ${status}`)
      }
      const uploads = (json as { uploads: UploadTarget[] }).uploads
      return uploads[0]
    },
    [],
  )

  const process = useCallback(
    async (id: string) => {
      const rec = records.current.get(id)
      if (!rec) return
      const gone = () => records.current.get(id) !== rec
      try {
        if (!rec.prepared) {
          update(id, { status: 'preparing', error: null })
          const prepared = await preparePhoto(rec.file)
          if (gone()) return
          if (prepared.kind === 'rejected') {
            update(id, { status: 'rejected', error: prepared.reason })
            return
          }
          rec.prepared = prepared
          if (prepared.kind === 'resized') update(id, { previewUrl: URL.createObjectURL(prepared.thumb) })
        }
        const prepared = rec.prepared
        if (prepared.kind === 'rejected') return
        update(id, { status: 'uploading', error: null })
        if (!rec.target) {
          if (latched.current) throw new SessionFailure('session failed earlier')
          const s = await ensureSession()
          if (gone()) return
          rec.target = await reserveSlot(s, prepared.kind === 'resized' ? 'jpg' : prepared.ext, prepared.kind === 'resized')
          if (gone()) return
          update(id, { n: rec.target.n })
        }
        await uploadPrepared(rec.target, prepared)
        if (gone()) return
        update(id, { status: 'done', error: null })
      } catch {
        if (gone()) return
        update(id, { status: 'failed', error: 'upload' })
      }
    },
    [ensureSession, reserveSlot, update],
  )

  const run = useCallback(
    (id: string) => {
      if (inFlight.current.has(id)) return
      inFlight.current.add(id)
      void limit.current(() => process(id)).finally(() => inFlight.current.delete(id))
    },
    [process],
  )

  const add = useCallback(
    (files: FileList | File[]): number => {
      const list = Array.from(files)
      const room = Math.max(0, MAX_PHOTOS - itemsRef.current.filter((p) => p.status !== 'rejected').length)
      const accepted = list.slice(0, room)
      for (const file of accepted) {
        const id = crypto.randomUUID()
        records.current.set(id, { file, prepared: null, target: null })
        itemsRef.current = [
          ...itemsRef.current,
          { id, name: file.name, previewUrl: null, status: 'preparing', error: null, n: null },
        ]
        run(id)
      }
      setPhotos(itemsRef.current)
      return list.length - accepted.length
    },
    [run],
  )

  const revoke = (url: string | null) => {
    if (url) URL.revokeObjectURL(url)
  }

  const remove = useCallback((id: string) => {
    records.current.delete(id)
    revoke(itemsRef.current.find((p) => p.id === id)?.previewUrl ?? null)
    itemsRef.current = itemsRef.current.filter((p) => p.id !== id)
    setPhotos(itemsRef.current)
  }, [])

  const retry = useCallback(
    (id: string) => {
      if (itemsRef.current.find((p) => p.id === id)?.status !== 'failed') return
      latched.current = false
      setSessionError(null)
      // Marked before it queues, so a second tap sees a photo that is already running.
      update(id, { status: 'uploading', error: null })
      run(id)
    },
    [run, update],
  )

  const retryAll = useCallback(() => {
    latched.current = false
    setSessionError(null)
    for (const p of itemsRef.current) {
      if (p.status === 'failed') {
        update(p.id, { status: 'uploading', error: null })
        run(p.id)
      }
    }
  }, [run, update])

  const markMissing = useCallback((ns: number[]) => {
    itemsRef.current = itemsRef.current.map((p) =>
      p.status === 'done' && p.n !== null && ns.includes(p.n) ? { ...p, status: 'failed', error: 'upload' } : p,
    )
    setPhotos(itemsRef.current)
  }, [])

  const manifest = useCallback((): PhotoManifestEntry[] => {
    const out: PhotoManifestEntry[] = []
    for (const p of itemsRef.current) {
      const rec = records.current.get(p.id)
      if (p.status !== 'done' || !rec?.prepared || !rec.target || rec.prepared.kind === 'rejected') continue
      const pr = rec.prepared
      out.push(
        pr.kind === 'resized'
          ? { n: rec.target.n, ext: 'jpg', thumb: true, width: pr.width, height: pr.height, bytes: pr.full.size }
          : { n: rec.target.n, ext: pr.ext, thumb: false, width: null, height: null, bytes: rec.file.size },
      )
    }
    return out
  }, [])

  useEffect(() => {
    const items = itemsRef
    return () => {
      for (const p of items.current) revoke(p.previewUrl)
    }
  }, [])

  const pending = photos.filter((p) => p.status === 'preparing' || p.status === 'uploading').length

  return { photos, add, remove, retry, pending, ensureSession, manifest, markMissing, sessionError, retryAll }
}
