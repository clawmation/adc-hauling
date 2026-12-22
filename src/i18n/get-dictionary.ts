import 'server-only'
import type { Locale } from './locales'

export type Dictionary = typeof import('./dictionaries/en.json')

const dictionaries: Record<Locale, () => Promise<Dictionary>> = {
  en: () => import('./dictionaries/en.json').then((m) => m.default),
  es: () => import('./dictionaries/es.json').then((m) => m.default),
  vi: () => import('./dictionaries/vi.json').then((m) => m.default),
}

export const getDictionary = (locale: Locale): Promise<Dictionary> => dictionaries[locale]()
