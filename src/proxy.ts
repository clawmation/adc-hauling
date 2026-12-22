import { NextRequest, NextResponse } from 'next/server'
import { defaultLocale, stripLocale } from '@/i18n/locales'

export function proxy(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone()
  const { pathname } = url
  // the owner's pages are English only and have their own root layout (app/admin)
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return NextResponse.next()
  const { locale } = stripLocale(pathname)
  // the global 404 renders outside the [lang] layout and reads its language from here
  const headers = new Headers(request.headers)
  headers.set('x-locale', locale)
  if (locale !== defaultLocale) return NextResponse.next({ request: { headers } })

  const prefix = `/${defaultLocale}`
  if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
    url.pathname = pathname.slice(prefix.length) || '/'
    return NextResponse.redirect(url, 308)
  }

  url.pathname = pathname === '/' ? prefix : prefix + pathname
  return NextResponse.rewrite(url, { request: { headers } })
}

export const config = {
  // _vercel serves Vercel Analytics (/_vercel/insights/*); a rewrite to /en/_vercel/... would 404 it
  matcher: '/((?!api|_next/static|_next/image|_vercel|images|og.jpg|favicon.ico|sitemap.xml|robots.txt).*)',
}
