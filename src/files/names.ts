/** Names that Windows keeps for itself, whatever follows a dot. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d) *(\.|$)/i

/** A document's name made safe for a file on any system. Pages are numbered if there are several. */
export function fileName(name: string, page = 1, pages = 1): string {
  const safe = name
    .replace(/\p{Bidi_Control}/gu, '') // Hidden characters that make a name read differently.
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
  const base = !safe || RESERVED.test(safe) ? `Scan ${safe}`.trim() : safe
  return pages > 1 ? `${base} - ${String(page).padStart(Math.max(2, String(pages).length), '0')}` : base
}

/** Such as "2.4 MB". */
export function describeSize(bytes: number): string {
  if (bytes < 999_500) return `${Math.max(1, Math.round(bytes / 1000))} KB`
  return `${(bytes / 1e6).toFixed(1)} MB`
}
