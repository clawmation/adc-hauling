/**
 * The site's own address, with no trailing slash, for canonical links, the sitemap and share
 * previews: NEXT_PUBLIC_SITE_URL when set, otherwise the production domain Vercel reports (the
 * custom domain, or the vercel.app one until there is one), otherwise the local address.
 */
export function siteUrl(): string {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL
  const url = process.env.NEXT_PUBLIC_SITE_URL || (domain ? `https://${domain}` : 'http://localhost:3100')
  return url.replace(/\/$/, '')
}
