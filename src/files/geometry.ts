export interface Point {
  x: number
  y: number
}

/** Page corners in order: top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point]

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Size of the straightened page, using the longer of each pair of opposite edges. */
export function flatSize([topLeft, topRight, bottomRight, bottomLeft]: Corners) {
  const width = Math.round(Math.max(distance(topLeft, topRight), distance(bottomLeft, bottomRight)))
  const height = Math.round(Math.max(distance(topLeft, bottomLeft), distance(topRight, bottomRight)))
  if (width < 1 || height < 1) throw new Error('The page corners are too close together')
  return { width, height }
}

/** Puts four corners in clockwise order, starting with the one nearest the top left. */
export function orderCorners(points: Point[]): Corners {
  const centerX = points.reduce((sum, { x }) => sum + x, 0) / points.length
  const centerY = points.reduce((sum, { y }) => sum + y, 0) / points.length
  const angle = ({ x, y }: Point) => Math.atan2(y - centerY, x - centerX)
  const clockwise = [...points].sort((a, b) => angle(a) - angle(b))
  const start = clockwise.reduce((best, { x, y }, i) => (x + y < clockwise[best]!.x + clockwise[best]!.y ? i : best), 0)
  return [0, 1, 2, 3].map((i) => clockwise[(start + i) % 4]!) as Corners
}

/** Whether every corner is close enough to a right angle to be a page seen at a slant. */
export function looksLikePage(corners: Corners): boolean {
  return corners.every((corner, i) => {
    const before = corners[(i + 3) % 4]!
    const after = corners[(i + 1) % 4]!
    const dot = (before.x - corner.x) * (after.x - corner.x) + (before.y - corner.y) * (after.y - corner.y)
    const cosine = dot / (distance(before, corner) * distance(after, corner))
    return Math.abs(cosine) < 0.6 // Between about 53 and 127 degrees.
  })
}

/** The starting corners when no page was found: the photo with a small margin. */
export const WHOLE_PHOTO: Corners = [
  { x: 0.05, y: 0.05 },
  { x: 0.95, y: 0.05 },
  { x: 0.95, y: 0.95 },
  { x: 0.05, y: 0.95 },
]

/** Moves one corner, keeping it inside the photo. Works in fractions of the photo's size. */
export function moveCorner(corners: Corners, index: number, { x, y }: Point): Corners {
  const inside = (value: number) => Math.min(1, Math.max(0, value))
  return corners.map((corner, i) => (i === index ? { x: inside(x), y: inside(y) } : corner)) as Corners
}

/** Whether corners given in fractions form a real page: no crossed sides, not tiny, not flipped. */
export function isUsable(corners: Corners): boolean {
  const turns = corners.map((corner, i) => {
    const next = corners[(i + 1) % 4]!
    const after = corners[(i + 2) % 4]!
    return (next.x - corner.x) * (after.y - next.y) - (next.y - corner.y) * (after.x - next.x)
  })
  return turns.every((turn) => turn > 0.002)
}

const MAX_EDGE = 3000
const MAX_PIXELS = 8_000_000

/** Shrinks a photo's size to what phones can process without running out of memory. */
export function fitSize(width: number, height: number) {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)))
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) }
}
