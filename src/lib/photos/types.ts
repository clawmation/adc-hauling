export const PHOTO_EXTS = ['jpg', 'png', 'webp', 'heic', 'heif', 'gif'] as const
export type PhotoExt = (typeof PHOTO_EXTS)[number]
