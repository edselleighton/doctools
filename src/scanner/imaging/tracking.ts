import type { Corners } from '../../files/geometry'

export interface Track {
  outline: Corners | undefined
  misses: number
  /** A different place where the page was last seen, until a second look confirms it. */
  moved?: Corners
}

export const NO_TRACK: Track = { outline: undefined, misses: 0 }

const MAX_MISSES = 8
const JUMP = 0.12

/** Largest distance between matching corners, as a fraction of the picture. */
export function cornerGap(a: Corners, b: Corners): number {
  return Math.max(...a.map(({ x, y }, i) => Math.hypot(x - b[i]!.x, y - b[i]!.y)))
}

/**
 * Follows the page from frame to frame: small shakes are smoothed, a real move is followed
 * once two frames in a row agree, and the outline survives a few frames without a page.
 */
export function follow({ outline, misses, moved }: Track, found: Corners | undefined): Track {
  if (!found) return misses + 1 >= MAX_MISSES ? NO_TRACK : { outline, misses: misses + 1 }
  if (!outline) return { outline: found, misses: 0 }
  if (cornerGap(outline, found) > JUMP) {
    const confirmed = moved && cornerGap(moved, found) <= JUMP
    // Without agreement for too long, the page is surely no longer where the outline is.
    if (confirmed || misses + 1 >= MAX_MISSES) return { outline: found, misses: 0 }
    return { outline, misses: misses + 1, moved: found }
  }
  const smooth = outline.map(({ x, y }, i) => ({ x: x + (found[i]!.x - x) * 0.5, y: y + (found[i]!.y - y) * 0.5 }))
  return { outline: smooth as Corners, misses: 0 }
}

/** Whether part of the page is outside the picture. */
export function runsOff(outline: Corners): boolean {
  return outline.some(({ x, y }) => Math.min(x, y, 1 - x, 1 - y) < 0.012)
}

/**
 * Chooses how to crop the photo. The user expects the outline they saw, so a page found
 * in the sharper photo is used only when it is nearly the same one.
 */
export function chooseOutline(shown: Corners | undefined, found: Corners | undefined): Corners | undefined {
  if (!shown) return found
  return found && agree(shown, found) ? found : shown
}

const agree = (shown: Corners, found: Corners) => cornerGap(shown, found) < 0.06

/** Whether a page can be cropped without asking the user to check it. */
export function isSure(shown: Corners | undefined, found: Corners | undefined): boolean {
  return found !== undefined && (!shown || agree(shown, found)) && !runsOff(found)
}
