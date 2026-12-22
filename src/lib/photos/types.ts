export const PHOTO_EXTS = ['jpg', 'png', 'webp', 'heic', 'heif', 'gif'] as const
export type PhotoExt = (typeof PHOTO_EXTS)[number]

/** The highest photo number: reserve_photo_slots hands out at most 30 per request, 0 to 29. */
export const MAX_PHOTO_N = 29
