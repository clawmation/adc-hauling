import { Inter_Tight } from 'next/font/google'

/** Inter Tight for the [lang] layout and the global 404, which renders outside that layout. */
export const sans = Inter_Tight({
  subsets: ['latin', 'vietnamese'],
  weight: ['200', '400', '500'],
  variable: '--sans',
  display: 'swap',
  fallback: ['system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
})
