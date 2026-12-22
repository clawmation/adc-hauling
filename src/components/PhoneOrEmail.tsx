import type { Dictionary } from '@/i18n/get-dictionary'
import { site } from '@/config/site'

/** The phone and the email as links, to end a sentence that asks the visitor to call. */
export function PhoneOrEmail({ dict }: { dict: Dictionary['contact'] }) {
  return (
    <>
      <a href={`tel:${site.phone.tel}`}>{site.phone.display}</a> {dict.orEmail}{' '}
      <a href={`mailto:${site.email}`}>{site.email}</a>
    </>
  )
}
