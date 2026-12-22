import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getDictionary } from '@/i18n/get-dictionary'
import { hasLocale } from '@/i18n/locales'
import '@/styles/admin.css'

// Business accounts. This layout checks nothing, since layouts don't run again on every
// navigation; each page and action calls requireCustomer.
export async function generateMetadata({ params }: LayoutProps<'/[lang]/account'>): Promise<Metadata> {
  const { lang } = await params
  if (!hasLocale(lang)) notFound()
  return { title: (await getDictionary(lang)).account.title, robots: { index: false, follow: false } }
}

export default function AccountLayout({ children }: LayoutProps<'/[lang]/account'>) {
  return children
}
