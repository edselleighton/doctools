/**
 * Reads the site-wide block ("/*") of a Cloudflare Pages `_headers` file, so
 * the local preview server sends the same headers as the deployed site.
 */
export function parseSiteHeaders(source: string): Record<string, string> {
  const headers: Record<string, string> = {}
  let inSiteBlock = false

  for (const line of source.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '' || text.startsWith('#')) continue

    if (!/^\s/.test(line)) {
      inSiteBlock = text === '/*'
      continue
    }
    if (!inSiteBlock) continue

    const colon = text.indexOf(':')
    if (colon < 1) throw new Error(`Invalid header line: ${text}`)
    headers[text.slice(0, colon).trim()] = text.slice(colon + 1).trim()
  }
  return headers
}
