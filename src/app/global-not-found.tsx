import { NotFound, notFoundLocale, notFoundMetadata } from '@/components/NotFound'
import { sans } from '@/app/fonts'
// gstack-lint-disable overflow-x-unclipped: globals.css sets overflow-x: clip on html and body, and the static pass does not follow this import
import '@/styles/globals.css'

// The 404 for unmatched urls. Next.js cannot compose one from the [lang] root layout, so this is the whole document.
export const generateMetadata = notFoundMetadata

export default async function GlobalNotFound() {
  const locale = await notFoundLocale()
  return (
    <html lang={locale} className={sans.variable}>
      <body>
        <NotFound locale={locale} />
      </body>
    </html>
  )
}
