const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Safe in HTML text and in a double- or single-quoted attribute. */
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITIES[c])

/** For a subject or header: line breaks become spaces, so a value can't add a header. */
export const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim()
