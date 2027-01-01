/** Reads page choices such as "1-3, 5, 20-". The result is in page order, each page once. */
export function readRanges(text: string, count: number): { pages: number[] } | { problem: string } {
  const parts = text.split(/[,;]/).map((part) => part.trim()).filter(Boolean)
  if (parts.length === 0) return { problem: 'Type the pages to save, such as 1-3, 5.' }
  const pages = new Set<number>()
  for (const part of parts) {
    const found = /^(\d{1,9})(?:\s*([-–—])\s*(\d{1,9})?)?$/.exec(part)
    if (!found) return { problem: `“${part}” is not a page or a range. Type them like 1-3, 5.` }
    const first = Number(found[1])
    // "5-" goes on to the last page, and "9-5" is meant as "5-9".
    const last = found[3] ? Number(found[3]) : found[2] ? Math.max(first, count) : first
    const missing = [first, last].find((page) => page < 1 || page > count)
    if (missing !== undefined) return { problem: count === 1 ? 'This PDF has only 1 page.' : `There is no page ${missing}. This PDF has pages 1 to ${count}.` }
    for (let page = Math.min(first, last); page <= Math.max(first, last); page += 1) pages.add(page)
  }
  return { pages: [...pages].sort((a, b) => a - b) }
}

/** The opposite: writes pages as short as possible. They have to be in order. */
export function writeRanges(pages: number[]): string {
  const ranges: [first: number, last: number][] = []
  for (const page of pages) {
    const range = ranges.at(-1)
    if (range && range[1] === page - 1) range[1] = page
    else ranges.push([page, page])
  }
  return ranges.map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`)).join(', ')
}
