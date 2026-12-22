import type { Metadata } from 'next'
import { site } from '@/config/site'
import { sans } from '@/app/fonts'
// gstack-lint-disable overflow-x-unclipped: globals.css sets overflow-x: clip on html and body, and the static pass does not follow this import
import '@/styles/globals.css'
import '@/styles/admin.css'

// The owner's pages: English only, private, and apart from the [lang] site. This layout checks
// nothing, since layouts don't run again on every navigation; each page and action calls requireOwner.
export const metadata: Metadata = {
  title: { default: site.name, template: `%s: ${site.name}` },
  robots: { index: false, follow: false },
}

export default function AdminLayout({ children }: LayoutProps<'/admin'>) {
  return (
    <html lang="en" className={sans.variable}>
      <body>{children}</body>
    </html>
  )
}
