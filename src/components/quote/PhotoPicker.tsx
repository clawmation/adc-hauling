'use client'

import { useState } from 'react'
import type { Dictionary } from '@/i18n/get-dictionary'
import { MAX_PHOTOS } from '@/lib/photos/plan'
import type { PhotoItem } from './usePhotoUploads'
import { FieldError } from './FieldError'

type Dict = Dictionary['quote']['photos']

/** What a tile says about its photo; nothing once it has uploaded. */
function badge(p: PhotoItem, d: Dict): string | null {
  if (p.status === 'preparing') return d.preparing
  if (p.status === 'uploading') return d.uploading
  if (p.status === 'failed') return d.retry
  if (p.status === 'rejected') return p.error === 'tooBig' ? d.tooBig : d.notImage
  return null
}

/**
 * The drop zone, its file input and a tile per photo. A failed tile is its own Retry button;
 * every tile has a Remove button under it.
 */
export function PhotoPicker({
  photos,
  onAdd,
  onRemove,
  onRetry,
  dict: d,
  required,
  error,
}: {
  photos: PhotoItem[]
  /** Returns how many files it left out past the 10-photo limit. */
  onAdd: (files: File[]) => number
  onRemove: (id: string) => void
  onRetry: (id: string) => void
  dict: Dict
  required: boolean
  error?: string | null
}) {
  const [ignored, setIgnored] = useState(0)
  return (
    <div className="field" role="group" aria-labelledby="photos-label">
      <span className="field-label" id="photos-label">
        {d.label}
        {!required && <> <span className="opt">{d.optional}</span></>}
      </span>
      <label className="drop" htmlFor="photos">
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M3 8a2 2 0 0 1 2-2h2.5l1.5-2h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <circle cx="12" cy="13" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <strong>{d.add}</strong>
        <span>{d.hint}</span>
        <input
          id="photos"
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'photos-error' : undefined}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            // cleared so picking the same file again still counts as a change
            e.currentTarget.value = ''
            if (files.length > 0) setIgnored(onAdd(files))
          }}
        />
      </label>
      <FieldError id="photos-error" message={error} />
      {ignored > 0 && <p className="field-note" role="status">{d.ignored.replace('{count}', String(ignored))}</p>}
      {photos.length > 0 && (
        <ul className="thumbs" aria-label={d.added}>
          {photos.map((p) => {
            const b = badge(p, d)
            const inner = (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob: preview, nothing for next/image to optimise */}
                {p.previewUrl && <img src={p.previewUrl} alt="" />}
                {b && <em>{b}</em>}
                <span>{p.name}</span>
              </>
            )
            return (
              <li className="thumb-cell" key={p.id}>
                {p.status === 'failed' ? (
                  <button type="button" className="thumb" data-status={p.status} onClick={() => onRetry(p.id)}>
                    {inner}
                  </button>
                ) : (
                  <div className="thumb" data-status={p.status}>
                    {inner}
                  </div>
                )}
                <button type="button" className="thumb-remove" aria-label={`${d.remove} ${p.name}`} onClick={() => onRemove(p.id)}>
                  {d.remove}
                </button>
              </li>
            )
          })}
          {photos.filter((p) => p.status !== 'rejected').length < MAX_PHOTOS && (
            <li className="thumb-cell" aria-hidden="true">
              <label className="thumb add" htmlFor="photos">+</label>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
