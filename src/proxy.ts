import { NextRequest, NextResponse } from 'next/server'
import { defaultLocale } from '@/i18n/locales'

export function proxy(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone()
  const { pathname } = url
  const isVi = pathname === '/vi' || pathname.startsWith('/vi/')
  if (isVi) return NextResponse.next()

  const prefix = `/${defaultLocale}`
  if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
    url.pathname = pathname.slice(prefix.length) || '/'
    return NextResponse.redirect(url, 308)
  }

  url.pathname = pathname === '/' ? prefix : prefix + pathname
  return NextResponse.rewrite(url)
}

export const config = {
  matcher: '/((?!api|_next/static|_next/image|images|og.jpg|favicon.ico|sitemap.xml|robots.txt).*)',
}
