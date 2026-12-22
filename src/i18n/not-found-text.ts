import en from './dictionaries/en.json'
import vi from './dictionaries/vi.json'

/** Only the 404 copy, so the client bundle does not carry the full dictionaries. */
export const notFoundText = { en: en.notFound, vi: vi.notFound }
