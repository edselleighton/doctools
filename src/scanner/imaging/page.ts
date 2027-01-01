import type * as OpenCv from '@techstark/opencv-js'
import { flatSize, looksLikePage, orderCorners, type Corners, type Point } from '../../files/geometry'

export type Cv = typeof OpenCv
export type Mat = OpenCv.Mat
type Keep = <T extends { delete(): void }>(item: T) => T

/** OpenCV memory is not garbage collected: everything passed to `keep` is deleted at the end. */
export function withMats<T>(work: (keep: Keep) => T): T {
  const items: { delete(): void }[] = []
  try {
    return work((item) => {
      items.push(item)
      return item
    })
  } finally {
    for (const item of items) item.delete()
  }
}

const SEARCH_EDGE = 640

/** Where the lines through a-b and c-d cross. */
function crossing(a: Point, b: Point, c: Point, d: Point): Point | undefined {
  const turn = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x)
  if (Math.abs(turn) < 1e-6) return undefined
  const along = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / turn
  return { x: a.x + along * (b.x - a.x), y: a.y + along * (b.y - a.y) }
}

/**
 * Reduces an outline to four sides by dropping the side that matters least and extending
 * its neighbors until they meet. A corner hidden by a finger is restored this way.
 */
function toFourSides(points: Point[]): Point[] | undefined {
  let shape = points
  while (shape.length > 4) {
    const n = shape.length
    let least: { added: number; at: number; corner: Point } | undefined
    for (let i = 0; i < n; i += 1) {
      const [before, start, end, after] = [shape[(i + n - 1) % n]!, shape[i]!, shape[(i + 1) % n]!, shape[(i + 2) % n]!]
      const corner = crossing(before, start, end, after)
      if (!corner) continue
      // The neighbors must meet beyond this side, not behind it.
      if ((corner.x - start.x) * (start.x - before.x) + (corner.y - start.y) * (start.y - before.y) < 0) continue
      const added = Math.abs((end.x - start.x) * (corner.y - start.y) - (end.y - start.y) * (corner.x - start.x))
      if (!least || added < least.added) least = { added, at: i, corner }
    }
    if (!least) return undefined
    const { at, corner } = least
    shape = shape.map((point, i) => (i === at ? corner : point)).filter((_, i) => i !== (at + 1) % n)
  }
  return shape.length === 4 ? shape : undefined
}

function area(shape: readonly Point[]): number {
  return Math.abs(shape.reduce((sum, { x, y }, i) => sum + x * shape[(i + 1) % 4]!.y - y * shape[(i + 1) % 4]!.x, 0)) / 2
}

type Line = [Point, Point]

/** Joins pieces of the same line, then returns the longest ones going across and down. */
function sortLines(ends: Int32Array): { across: Line[]; down: Line[] } {
  const lines = Array.from({ length: ends.length / 4 }, (_, i) => {
    const line: Line = [{ x: ends[i * 4]!, y: ends[i * 4 + 1]! }, { x: ends[i * 4 + 2]!, y: ends[i * 4 + 3]! }]
    return { line, length: Math.hypot(line[1].x - line[0].x, line[1].y - line[0].y) }
  }).sort((a, b) => b.length - a.length)
  const kept: Line[] = []
  const away = ([a, b]: Line, { x, y }: Point) => Math.abs((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)
  for (const { line } of lines) if (!kept.some((other) => away(other, line[0]) < 3 && away(other, line[1]) < 3)) kept.push(line)
  const isAcross = ([a, b]: Line) => Math.abs(b.x - a.x) > Math.abs(b.y - a.y)
  return { across: kept.filter(isAcross).slice(0, 10), down: kept.filter((line) => !isAcross(line)).slice(0, 10) }
}

interface Pixels {
  width: number
  height: number
  /** Brightness of the weakest color, without writing. */
  data: Uint8Array
  /** How colorful each spot is. */
  color: Uint8Array
}

const SAMPLES = 32
const STEP = 4
const FINALISTS = 8
const FAINTEST = 4

/**
 * How much a shape looks like a sheet of paper, from 0 to 1. Along each side, the picture
 * should change the same way when crossing the edge, and the inside should be mostly even
 * and gray or white. Undefined when it cannot be a page.
 */
function rate({ width, height, data, color }: Pixels, corners: Corners): number | undefined {
  const center = { x: corners.reduce((sum, { x }) => sum + x / 4, 0), y: corners.reduce((sum, { y }) => sum + y / 4, 0) }
  const supports: number[] = []
  let brighterSides = 0
  for (let i = 0; i < 4; i += 1) {
    const start = corners[i]!
    const end = corners[(i + 1) % 4]!
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    if (length < 20) return undefined
    let outX = ((end.y - start.y) / length) * STEP
    let outY = ((start.x - end.x) / length) * STEP
    if ((start.x - center.x) * outX + (start.y - center.y) * outY < 0) [outX, outY] = [-outX, -outY]
    let brighter = 0
    let darker = 0
    let seen = 0
    for (let k = 0; k < SAMPLES; k += 1) {
      const t = 0.04 + (0.92 * k) / (SAMPLES - 1)
      const x = start.x + (end.x - start.x) * t
      const y = start.y + (end.y - start.y) * t
      const outerX = Math.round(x + outX)
      const outerY = Math.round(y + outY)
      const innerX = Math.round(x - outX)
      const innerY = Math.round(y - outY)
      if (Math.min(outerX, outerY, innerX, innerY) < 0 || Math.max(outerX, innerX) >= width || Math.max(outerY, innerY) >= height) continue
      seen += 1
      const change = data[innerY * width + innerX]! - data[outerY * width + outerX]!
      if (Math.abs(change) > FAINTEST) {
        const weight = 0.6 + 0.4 * Math.min(1, Math.abs(change) / 24)
        if (change > 0) brighter += weight
        else darker += weight
      }
    }
    if (seen <= SAMPLES / 2) continue // This side is outside the picture.
    supports.push(Math.abs(brighter - darker) / seen)
    if (brighter > darker) brighterSides += 1
  }
  if (supports.length < 3) return undefined
  supports.sort((a, b) => a - b)
  // One side may be mostly curled or covered, if the others are clear.
  if (supports[0]! < (supports.length === 4 && supports[1]! > 0.65 ? 0 : 0.35)) return undefined
  // A side outside the picture cannot be checked, which makes the shape a little less certain.
  const edges = (supports.reduce((sum, value) => sum + value, 0) / supports.length) * (supports.length === 4 ? 1 : 0.95)
  if (edges < 0.5) return undefined

  // Look at a grid of spots inside the shape.
  const spots: number[] = []
  let tint = 0
  for (let v = 1; v < 10; v += 1) {
    for (let u = 1; u < 10; u += 1) {
      const [a, b, c, d] = corners
      const p = (key: 'x' | 'y') => ((a[key] * (10 - u) + b[key] * u) * (10 - v) + (d[key] * (10 - u) + c[key] * u) * v) / 100
      const at = Math.min(height - 1, Math.round(p('y'))) * width + Math.min(width - 1, Math.round(p('x')))
      spots.push(data[at]!)
      tint += color[at]! / Math.max(30, data[at]! + color[at]!) / 81
    }
  }
  const middle = [...spots].sort((a, b) => a - b)[40]!
  const near = (a: number, b: number) => (Math.abs(a - b) < 8 + Math.max(a, b) * 0.12 ? 1 : 0)
  let even = 0
  for (let i = 0; i < 81; i += 1) {
    if (i % 9 < 8) even += near(spots[i]!, spots[i + 1]!) / 144
    if (i < 72) even += near(spots[i]!, spots[i + 9]!) / 144
  }
  const paper = even * (1 - Math.min(0.6, Math.max(0, tint - 0.12) * 1.5)) * (0.7 + 0.3 * Math.min(1, middle / 80))
  return edges * paper * (0.8 + 0.05 * brighterSides)
}

/** Moves each side to where the picture changes most sharply, then finds the corners again. */
function snapToEdges({ width, height, data }: Pixels, corners: Corners): Corners {
  const reach = 7
  const at = (x: number, y: number) =>
    data[Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))]!
  const sides = corners.map((start, i) => {
    const end = corners[(i + 1) % 4]!
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    const out = { x: (end.y - start.y) / length, y: (start.x - end.x) / length }
    const on = (t: number, shift: number) => ({
      x: start.x + (end.x - start.x) * t + out.x * shift,
      y: start.y + (end.y - start.y) * t + out.y * shift,
    })
    /** The usual distance to the edge along part of the side, ignoring odd spots such as fingers. */
    const shiftNear = (from: number) => {
      const shifts: number[] = []
      for (let k = 0; k < SAMPLES / 2; k += 1) {
        const t = from + (0.4 * k) / (SAMPLES / 2 - 1)
        let sharpest = { change: 8, shift: undefined as number | undefined }
        for (let shift = -reach; shift <= reach; shift += 0.5) {
          const outer = on(t, shift + 1.5)
          const inner = on(t, shift - 1.5)
          const change = Math.abs(at(outer.x, outer.y) - at(inner.x, inner.y))
          if (change > sharpest.change) sharpest = { change, shift }
        }
        if (sharpest.shift !== undefined) shifts.push(sharpest.shift)
      }
      shifts.sort((a, b) => a - b)
      const part = (fraction: number) => shifts[Math.floor(shifts.length * fraction)]!
      // Leave the side alone where the edge is unclear or curved.
      return shifts.length < SAMPLES / 4 || part(0.75) - part(0.25) > 2 ? 0 : part(0.5)
    }
    return [on(0.25, shiftNear(0.05)), on(0.75, shiftNear(0.55))] as const
  })
  return corners.map((corner, i) => {
    const moved = crossing(...sides[(i + 3) % 4]!, ...sides[i]!)
    if (!moved || Math.hypot(moved.x - corner.x, moved.y - corner.y) > reach * 2) return corner
    return { x: Math.min(width, Math.max(0, moved.x)), y: Math.min(height, Math.max(0, moved.y)) }
  }) as Corners
}

/** Finds the page in an RGBA photo. Returns undefined when nothing looks like one. */
export function findPage(cv: Cv, photo: Mat): Corners | undefined {
  return withMats((keep) => {
    const scale = Math.min(1, SEARCH_EDGE / Math.max(photo.cols, photo.rows))
    const small = keep(new cv.Mat())
    cv.resize(photo, small, new cv.Size(Math.max(1, Math.round(photo.cols * scale)), Math.max(1, Math.round(photo.rows * scale))), 0, 0, cv.INTER_AREA)
    // The weakest of red, green, and blue: white paper stays bright, colored surfaces turn dark.
    const channels = keep(new cv.MatVector())
    cv.split(small, channels)
    const [red, green, blue] = [keep(channels.get(0)), keep(channels.get(1)), keep(channels.get(2))]
    const paper = keep(new cv.Mat())
    cv.min(red, green, paper)
    cv.min(paper, blue, paper)
    const color = keep(new cv.Mat())
    cv.max(red, green, color)
    cv.max(color, blue, color)
    cv.subtract(color, paper, color)
    cv.GaussianBlur(color, color, new cv.Size(9, 9), 0)
    cv.GaussianBlur(paper, paper, new cv.Size(5, 5), 0)
    const frame = paper.cols * paper.rows

    const square = (size: number) => keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(size, size)))
    const plain = keep(new cv.Mat()) // Without writing.
    cv.morphologyEx(paper, plain, cv.MORPH_CLOSE, square(9))
    cv.medianBlur(plain, plain, 5)

    // Several views of the photo, each showing possible pages as white areas.
    const bright = keep(new cv.Mat())
    cv.threshold(plain, bright, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
    cv.morphologyEx(bright, bright, cv.MORPH_OPEN, square(9)) // Cuts off small bright neighbors.
    const views = [bright]
    // Areas enclosed by edges, from faint to strong. This finds a page on a surface nearly as
    // bright as itself, and one that runs off the photo.
    for (const [low, high, thickness] of [[8, 20, 5], [20, 50, 3]] as const) {
      const view = keep(new cv.Mat())
      cv.Canny(plain, view, low, high)
      cv.dilate(view, view, square(thickness))
      cv.bitwise_not(view, view)
      views.push(view)
    }

    // Copies, because OpenCV's own memory can move while it works.
    const pixels = { width: plain.cols, height: plain.rows, data: plain.data.slice() as Uint8Array, color: color.data.slice() as Uint8Array }
    const best: { corners: Corners; score: number; weight: number }[] = [] // The best few, best first.

    /** Remembers a possible page if it is among the best. Shapes filled in the photo are trusted more than loose lines. */
    function offer(corners: Corners, size: number, trust = 1) {
      const weight = (size / frame) ** 0.5 * trust
      const worst = best.length === FINALISTS ? best.at(-1)!.score : 0
      if (weight < worst) return
      const rating = rate(pixels, corners)
      if (rating === undefined || rating < 0.6) return
      const score = rating * rating * weight
      if (score <= worst) return
      best.push({ corners, score, weight })
      best.sort((a, b) => b.score - a.score)
      best.splice(FINALISTS)
    }

    function consider(points: number[], filled: number) {
      const hull = keep(new cv.Mat())
      cv.convexHull(keep(cv.matFromArray(points.length / 2, 1, cv.CV_32SC2, points)), hull)
      const shape = keep(new cv.Mat())
      cv.approxPolyDP(hull, shape, 0.012 * cv.arcLength(hull, true), true)
      if (shape.rows > 10) return
      const four = toFourSides(Array.from({ length: shape.rows }, (_, i) => ({ x: shape.data32S[i * 2]!, y: shape.data32S[i * 2 + 1]! })))
      if (!four) return
      const inside = four.map(({ x, y }) => ({ x: Math.min(plain.cols - 1, Math.max(0, x)), y: Math.min(plain.rows - 1, Math.max(0, y)) }))
      if (four.some(({ x, y }, i) => Math.hypot(x - inside[i]!.x, y - inside[i]!.y) > SEARCH_EDGE * 0.03)) return
      const corners = orderCorners(inside)
      const size = area(corners)
      // The four corners must cover nearly the same area as the shape, which rules out round things.
      if (size > frame * 0.98 || filled / size < 0.8 || !looksLikePage(corners)) return
      offer(corners, size, 1.25)
    }

    for (const view of views) {
      const outlines = keep(new cv.MatVector())
      cv.findContours(view, outlines, keep(new cv.Mat()), cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
      const shapes: { points: number[]; filled: number }[] = []
      for (let i = 0; i < outlines.size(); i += 1) {
        const outline = keep(outlines.get(i))
        const filled = cv.contourArea(outline)
        if (filled > frame * 0.02) shapes.push({ points: Array.from(outline.data32S), filled })
      }
      shapes.sort((a, b) => b.filled - a.filled)
      shapes.forEach((shape, i) => {
        if (shape.filled > frame * 0.04) consider(shape.points, shape.filled)
        // A shadow or fold can split a page in two, so try neighbors together as well.
        for (const other of shapes.slice(i + 1, 6)) consider([...shape.points, ...other.points], shape.filled + other.filled)
      })
    }

    // Shapes made of any four straight lines. This finds a page whose outline is broken by
    // fingers, or runs into things behind it.
    const edges = keep(new cv.Mat())
    cv.Canny(plain, edges, 15, 40)
    const found = keep(new cv.Mat())
    cv.HoughLinesP(edges, found, 1, Math.PI / 180, 30, Math.min(plain.cols, plain.rows) * 0.12, 12)
    const { across, down } = sortLines(found.data32S)
    // The page may run off the photo, so the photo's own border can stand in for one side.
    const [right, bottom] = [plain.cols, plain.rows]
    across.push([{ x: 0, y: 0 }, { x: right, y: 0 }], [{ x: 0, y: bottom }, { x: right, y: bottom }])
    down.push([{ x: 0, y: 0 }, { x: 0, y: bottom }], [{ x: right, y: 0 }, { x: right, y: bottom }])
    for (const [i, top] of across.entries()) {
      for (const bottom of across.slice(i + 1)) {
        for (const [j, left] of down.entries()) {
          for (const right of down.slice(j + 1)) {
            const four = [crossing(...top, ...left), crossing(...top, ...right), crossing(...bottom, ...right), crossing(...bottom, ...left)]
            if (!four.every((point) => point && point.x > -4 && point.y > -4 && point.x < plain.cols + 4 && point.y < plain.rows + 4)) continue
            const corners = orderCorners(four as Point[])
            const size = area(corners)
            if (size < frame * 0.04 || size > frame * 0.98 || !looksLikePage(corners)) continue
            offer(corners, size)
          }
        }
      }
    }
    // Lines are only roughly placed, so compare the finalists again once they fit the edges.
    let winner: { corners: Corners; score: number } | undefined
    for (const { corners, weight } of best) {
      const snapped = snapToEdges(pixels, corners)
      const score = (rate(pixels, snapped) ?? 0) ** 2 * weight
      if (!winner || score > winner.score) winner = { corners: snapped, score }
    }
    return winner?.corners.map(({ x, y }) => ({ x: x / scale, y: y / scale })) as Corners | undefined
  })
}

/** Straightens the page, leaving out a sliver at each side where the background shows. */
export function flattenPage(cv: Cv, photo: Mat, corners: Corners): Mat {
  return withMats((keep) => {
    const { width, height } = flatSize(corners)
    const inset = Math.round(Math.min(width, height) * 0.004)
    const from = keep(cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap(({ x, y }) => [x, y])))
    const right = width - inset
    const bottom = height - inset
    const to = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [-inset, -inset, right, -inset, right, bottom, -inset, bottom]))
    const flat = new cv.Mat()
    const size = new cv.Size(width - 2 * inset, height - 2 * inset)
    cv.warpPerspective(photo, flat, keep(cv.getPerspectiveTransform(from, to)), size, cv.INTER_LINEAR, cv.BORDER_REPLICATE)
    return flat
  })
}

/** Brightness below which the given fraction of a gray image falls. */
function percentile(counts: Float32Array, total: number, fraction: number): number {
  let seen = 0
  for (let level = 0; level < 256; level += 1) {
    seen += counts[level]!
    if (seen >= total * fraction) return level
  }
  return 255
}

/** Finds solid scraps of background along the sides, left by a page that is bent or not quite cropped. */
function findScraps(cv: Cv, even: Mat, white: number): Mat {
  return withMats((keep) => {
    const small = keep(new cv.Mat())
    const shrink = Math.min(1, 600 / Math.max(even.cols, even.rows))
    cv.resize(even, small, new cv.Size(Math.max(1, Math.round(even.cols * shrink)), Math.max(1, Math.round(even.rows * shrink))), 0, 0, cv.INTER_AREA)
    const channels = keep(new cv.MatVector())
    cv.split(small, channels)
    const weakest = keep(new cv.Mat())
    cv.min(keep(channels.get(0)), keep(channels.get(1)), weakest)
    cv.min(weakest, keep(channels.get(2)), weakest)
    // Continue the sides outward, so that thin scraps count as solid but pen strokes do not.
    const border = 6
    cv.copyMakeBorder(weakest, weakest, border, border, border, border, cv.BORDER_REPLICATE)
    const colors = keep(new cv.Mat())
    cv.copyMakeBorder(small, colors, border, border, border, border, cv.BORDER_REPLICATE)
    const dark = keep(new cv.Mat())
    cv.threshold(weakest, dark, white * 0.72, 255, cv.THRESH_BINARY_INV)
    const joined = keep(new cv.Mat()) // Before thin parts, such as those around lettering, are dropped.
    cv.connectedComponents(dark, joined)
    const patch = joined.data32S.slice() as Int32Array
    const brush = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)))
    cv.morphologyEx(dark, dark, cv.MORPH_OPEN, brush)

    const labels = keep(new cv.Mat())
    const count = cv.connectedComponents(dark, labels)
    const { rows, cols } = dark
    const label = labels.data32S
    const depth = Math.round(border + Math.min(small.cols, small.rows) * 0.045)
    const sizes = new Uint32Array(count)
    const deep = new Uint32Array(count)
    const atSide = new Uint8Array(count)
    for (let y = 0, at = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1, at += 1) {
        sizes[label[at]!]! += 1
        const inward = Math.min(x, y, cols - 1 - x, rows - 1 - y)
        if (inward >= depth) deep[label[at]!]! += 1
        if (inward === 0) atSide[label[at]!] = 1
      }
    }
    // Going inward from a side, a scrap stays dark until the paper starts. In a printed bar,
    // lettering makes it lighter and then dark again. Writing on the paper beside a scrap does
    // too, but is not joined to it.
    const lettered = new Uint32Array(count)
    const levels = colors.data // Red, green, and blue, since colored lettering may show in only one.
    const isLettered = (start: number, step: number, reach: number, channel: number) => {
      let darkest = 255
      let lightest = 0
      for (let i = 0; i < reach; i += 1) {
        const at = start + i * step
        const level = levels[at * 3 + channel]!
        if (level < darkest) darkest = level
        if (level > darkest + 30) lightest = Math.max(lightest, level)
        if (lightest > 0 && level < lightest - 30 && patch[at] === patch[start]) return true
      }
      return false
    }
    const goInward = (start: number, step: number, reach: number) => {
      const scrap = label[start]!
      if (scrap > 0 && [0, 1, 2].some((channel) => isLettered(start, step, reach, channel))) lettered[scrap]! += 1
    }
    for (let x = depth; x < cols - depth; x += 1) {
      goInward(x, cols, Math.min(depth, rows))
      goInward((rows - 1) * cols + x, -cols, Math.min(depth, rows))
    }
    for (let y = depth; y < rows - depth; y += 1) {
      goInward(y * cols, 1, Math.min(depth, cols))
      goInward(y * cols + cols - 1, -1, Math.min(depth, cols))
    }
    const isScrap = Array.from(sizes, (size, i) => i > 0 && atSide[i] === 1 && deep[i]! < size * 0.05 && lettered[i]! < 6)
    dark.data.set(Uint8Array.from(label, (value) => (isScrap[value] ? 255 : 0)))
    cv.dilate(dark, dark, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7)))) // Takes the soft rim too.

    const scraps = new cv.Mat()
    const inside = keep(dark.roi(new cv.Rect(border, border, small.cols, small.rows)))
    cv.resize(inside, scraps, new cv.Size(even.cols, even.rows), 0, 0, cv.INTER_LINEAR)
    cv.threshold(scraps, scraps, 127, 255, cv.THRESH_BINARY)
    return scraps
  })
}

/**
 * Estimates the color of the bare paper everywhere, as if nothing were on it. Also returns
 * where there are pictures and other large dark areas, which are not ink, as soft-edged white.
 */
function readPaper(cv: Cv, rgb: Mat): { paper: Mat; pictures: Mat } {
  return withMats((keep) => {
    const small = keep(new cv.Mat()) // A small copy is enough.
    const shrink = Math.min(1, 400 / Math.max(rgb.cols, rgb.rows))
    cv.resize(rgb, small, new cv.Size(Math.max(1, Math.round(rgb.cols * shrink)), Math.max(1, Math.round(rgb.rows * shrink))), 0, 0, cv.INTER_AREA)
    const square = (size: number) => keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(size, size)))

    // Without writing: follows shadows closely, but takes a picture for dark paper.
    const near = keep(new cv.Mat())
    cv.morphologyEx(small, near, cv.MORPH_CLOSE, square(11))
    cv.medianBlur(near, near, 15)
    // Without pictures either, but only roughly right in shadows.
    const wide = keep(new cv.Mat())
    cv.medianBlur(small, wide, 3)
    cv.morphologyEx(wide, wide, cv.MORPH_CLOSE, square(57))
    cv.GaussianBlur(wide, wide, new cv.Size(31, 31), 0)

    // Where the two disagree strongly, there is a picture. It reaches as far as they disagree at all.
    const mask = keep(new cv.Mat(small.rows, small.cols, cv.CV_8UC1))
    const ratios = new Float32Array(small.rows * small.cols)
    const nearby = near.data
    const around = wide.data
    for (let at = 0; at < ratios.length; at += 1) {
      const ratio = (c: number) => nearby[at * 3 + c]! / Math.max(1, around[at * 3 + c]!)
      ratios[at] = Math.min(ratio(0), ratio(1), ratio(2))
    }
    mask.data.set(Uint8Array.from(ratios, (ratio) => (ratio < 0.9 ? 255 : 0)))
    const labels = keep(new cv.Mat())
    const isPicture = new Uint8Array(cv.connectedComponents(mask, labels))
    const label = labels.data32S
    ratios.forEach((ratio, at) => {
      if (ratio < 0.68) isPicture[label[at]!] = 255
    })
    isPicture[0] = 0
    mask.data.set(Uint8Array.from(label, (value) => isPicture[value]!))
    cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, square(21))
    cv.dilate(mask, mask, square(21))
    const blend = keep(new cv.Mat())
    cv.GaussianBlur(mask, blend, new cv.Size(15, 15), 0)
    const shares = blend.data
    const bare = near.data
    const rough = wide.data
    for (let at = 0; at < bare.length; at += 1) {
      const share = shares[Math.floor(at / 3)]! / 255
      bare[at] = bare[at]! * (1 - share) + rough[at]! * share
    }

    const size = new cv.Size(rgb.cols, rgb.rows)
    const paper = new cv.Mat()
    cv.resize(near, paper, size, 0, 0, cv.INTER_LINEAR)
    const pictures = new cv.Mat()
    cv.resize(blend, pictures, size, 0, 0, cv.INTER_LINEAR)
    return { paper, pictures }
  })
}

/** Turns an RGBA page into a clean scan: even white paper, dark ink, and colors and pictures kept. */
export function cleanPage(cv: Cv, page: Mat): Mat {
  return withMats((keep) => {
    const rgb = keep(new cv.Mat())
    cv.cvtColor(page, rgb, cv.COLOR_RGBA2RGB)

    // Small photos, such as webcam ones, are noisy. Calm the noise without blurring strokes,
    // then enlarge them so that strokes come out smooth.
    const enlarge = Math.min(2, 2000 / Math.max(rgb.cols, rgb.rows))
    if (enlarge > 1.1) {
      const calm = keep(new cv.Mat())
      cv.bilateralFilter(rgb, calm, 7, 22, 4)
      cv.resize(calm, rgb, new cv.Size(Math.round(rgb.cols * enlarge), Math.round(rgb.rows * enlarge)), 0, 0, cv.INTER_CUBIC)
    }

    const { paper, pictures } = readPaper(cv, rgb)
    keep(paper)
    keep(pictures)

    // Dividing by the paper removes shadows and tints.
    const even = keep(new cv.Mat())
    cv.divide(rgb, paper, even, 255)

    // Stretch the contrast: most of a page is paper, so the median is the paper's level.
    const gray = keep(new cv.Mat())
    cv.cvtColor(even, gray, cv.COLOR_RGB2GRAY)
    const counts = keep(new cv.Mat())
    const grays = keep(new cv.MatVector())
    grays.push_back(gray)
    const writing = keep(new cv.Mat())
    cv.threshold(pictures, writing, 0, 255, cv.THRESH_BINARY_INV)
    const total = cv.countNonZero(writing)
    cv.calcHist(grays, [0], writing, counts, [256], [0, 256])
    const median = percentile(counts.data32F, total, 0.5)
    const spread = median - percentile(counts.data32F, total, 0.25)
    // A page that is nearly all pictures has too little paper to measure.
    const measurable = total > gray.rows * gray.cols * 0.1
    const white = measurable ? Math.max(100, median - Math.min(24, Math.max(4, spread * 1.5))) : 240
    const black = measurable ? Math.min(white - 60, Math.max(20, percentile(counts.data32F, total, 0.01))) : 20

    // Only the brightness is stretched. Colors get their own curve: the faintest tints are
    // noise and are dropped, while real colors, such as ruled lines and red ink, are kept.
    const curve = (darkest: number, power: number) =>
      keep(
        cv.matFromArray(1, 256, cv.CV_8UC3, Array.from({ length: 256 }, (_, level) => {
          const position = Math.min(1, Math.max(0, (level - darkest) / (white - darkest)))
          const strength = Math.max(0, Math.abs(level - 128) - 4) * 1.4
          const tint = Math.max(0, Math.min(255, Math.round(128 + Math.sign(level - 128) * strength)))
          return [Math.round(255 * position ** power), tint, tint]
        }).flat()),
      )
    const scraps = keep(findScraps(cv, even, white))
    cv.cvtColor(even, even, cv.COLOR_RGB2YCrCb)
    const soft = keep(new cv.Mat())
    cv.LUT(even, curve(Math.min(black, 20), 1), soft)
    cv.LUT(even, curve(black, 1.2), even)
    const share = pictures.data
    const gentle = soft.data
    const strong = even.data
    for (let at = 0; at < share.length; at += 1) {
      if (share[at] === 0) continue
      for (let c = at * 3; c < at * 3 + 3; c += 1) strong[c] = strong[c]! + ((gentle[c]! - strong[c]!) * share[at]!) / 255
    }
    cv.cvtColor(even, even, cv.COLOR_YCrCb2RGB)
    even.setTo(new cv.Scalar(255, 255, 255, 255), scraps)

    const clean = new cv.Mat()
    cv.cvtColor(even, clean, cv.COLOR_RGB2RGBA)
    return clean
  })
}
