import { NotFound, notFoundLocale, notFoundMetadata } from '@/components/NotFound'

// The 404 for notFound() called in a page, inside the [lang] layout.
export const generateMetadata = notFoundMetadata

export default async function LangNotFound() {
  return <NotFound locale={await notFoundLocale()} />
}
