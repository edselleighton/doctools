import type { Mat } from '@techstark/opencv-js'
import { beforeAll, expect, it } from 'vitest'
import type { Corners, Point } from '../../src/files/geometry'
import { cleanPage, findPage, flattenPage, type Cv } from '../../src/scanner/imaging/page'
import { loadOpenCv } from '../support/opencv'

let cv: Cv
beforeAll(async () => {
  ;({ cv } = await loadOpenCv())
}, 20_000)

const corners: Corners = [{ x: 260, y: 150 }, { x: 1010, y: 190 }, { x: 960, y: 1090 }, { x: 180, y: 1020 }]

function fill(mat: Mat, points: Point[], color: number[]) {
  const shape = cv.matFromArray(points.length, 1, cv.CV_32SC2, points.flatMap(({ x, y }) => [x, y]))
  const shapes = new cv.MatVector()
  shapes.push_back(shape)
  cv.fillPoly(mat, shapes, new cv.Scalar(...color))
  shape.delete()
  shapes.delete()
}

const pixel = (mat: Mat, x: number, y: number) => [...mat.ucharPtr(y, x).slice(0, 3)] as [number, number, number]

it('finds a tilted page to within a few pixels, whatever is written on it', () => {
  const photo = new cv.Mat(1200, 1200, cv.CV_8UC4, new cv.Scalar(60, 50, 45, 255))
  fill(photo, corners, [175, 172, 165, 255])
  for (let y = 300; y < 900; y += 60) cv.line(photo, new cv.Point(330, y), new cv.Point(850, y + 25), new cv.Scalar(40, 40, 60, 255), 8)
  const found = findPage(cv, photo)
  photo.delete()
  expect(found).toBeDefined()
  found!.forEach((corner, i) => {
    expect(Math.hypot(corner.x - corners[i]!.x, corner.y - corners[i]!.y)).toBeLessThan(12)
  })
})

it('finds nothing in a photo without a page', () => {
  const photo = new cv.Mat(900, 1200, cv.CV_8UC4, new cv.Scalar(90, 90, 90, 255))
  cv.circle(photo, new cv.Point(600, 450), 300, new cv.Scalar(200, 200, 200, 255), -1)
  expect(findPage(cv, photo)).toBeUndefined()
  photo.delete()
})

function expectFound(photo: Mat, expected: Corners) {
  const found = findPage(cv, photo)
  photo.delete()
  expect(found).toBeDefined()
  found!.forEach((corner, i) => expect(Math.hypot(corner.x - expected[i]!.x, corner.y - expected[i]!.y), `corner ${i}`).toBeLessThan(20))
}

const desk = (...color: number[]) => new cv.Mat(1200, 1600, cv.CV_8UC4, new cv.Scalar(...color, 255))
const card: Corners = [{ x: 520, y: 440 }, { x: 1280, y: 460 }, { x: 1275, y: 915 }, { x: 500, y: 890 }]

it('finds a small card on patterned cloth, not the bigger shapes around it', () => {
  const photo = desk(170, 25, 45)
  for (let x = -1200; x < 1600; x += 24) cv.line(photo, new cv.Point(x, 0), new cv.Point(x + 1200, 1200), new cv.Scalar(190, 130, 135, 255), 4)
  fill(photo, [{ x: 0, y: 0 }, { x: 760, y: 0 }, { x: 0, y: 270 }], [40, 45, 55, 255])
  fill(photo, card, [225, 220, 228, 255])
  cv.line(photo, new cv.Point(520, 530), new cv.Point(1270, 550), new cv.Scalar(210, 90, 100, 255), 3)
  for (let y = 580; y < 880; y += 32) cv.line(photo, new cv.Point(520, y), new cv.Point(1270, y + 20), new cv.Scalar(120, 150, 210, 255), 2)
  expectFound(photo, card)
})

it('finds a page only slightly brighter than the surface under it', () => {
  const photo = desk(188, 185, 180)
  fill(photo, card, [208, 205, 200, 255])
  expectFound(photo, card)
})

it('restores a corner hidden by a hand', () => {
  const photo = desk(80, 75, 70)
  fill(photo, card, [215, 212, 205, 255])
  cv.ellipse(photo, new cv.Point(1290, 925), new cv.Size(130, 80), 35, 0, 360, new cv.Scalar(120, 88, 72, 255), -1)
  expectFound(photo, card)
})

it('finds a dim card held up in front of a lighter wall and a dark room', () => {
  const photo = desk(35, 25, 28)
  fill(photo, [{ x: 0, y: 0 }, { x: 1600, y: 0 }, { x: 1600, y: 560 }, { x: 0, y: 500 }], [165, 168, 160, 255]) // Wall
  fill(photo, [{ x: 0, y: 500 }, { x: 640, y: 560 }, { x: 640, y: 620 }, { x: 0, y: 560 }], [125, 105, 90, 255]) // Shelf
  fill(photo, [{ x: 1230, y: 0 }, { x: 1600, y: 0 }, { x: 1600, y: 1200 }, { x: 1300, y: 1200 }], [30, 15, 20, 255]) // Door
  fill(photo, card, [122, 120, 124, 255])
  for (let y = 520; y < 880; y += 36) cv.line(photo, new cv.Point(520, y), new cv.Point(1270, y + 20), new cv.Scalar(90, 105, 135, 255), 3)
  for (const y of [700, 800]) cv.ellipse(photo, new cv.Point(420, y), new cv.Size(150, 42), 4, 0, 360, new cv.Scalar(150, 105, 88, 255), -1) // Fingers
  expectFound(photo, card)
})

it('finds a whole page that is partly in shadow', () => {
  const photo = desk(80, 75, 70)
  fill(photo, card, [215, 212, 205, 255])
  const shaded = photo.roi(new cv.Rect(0, 0, 850, 1200))
  shaded.convertTo(shaded, -1, 0.55, 0)
  shaded.delete()
  expectFound(photo, card)
})

it('does not mistake a bare desk or a bright window for a page', () => {
  const bare = desk(150, 140, 130)
  expect(findPage(cv, bare)).toBeUndefined()
  fill(bare, [{ x: 1150, y: 0 }, { x: 1600, y: 0 }, { x: 1600, y: 800 }, { x: 1150, y: 800 }], [250, 250, 250, 255])
  expect(findPage(cv, bare)).toBeUndefined()
  bare.delete()
})

it('copes with photos that are only a line or a dot', () => {
  for (const [rows, cols] of [[1, 2000], [2000, 1], [1, 1]] as const) {
    const photo = new cv.Mat(rows, cols, cv.CV_8UC4, new cv.Scalar(200, 200, 200, 255))
    expect(findPage(cv, photo)).toBeUndefined()
    photo.delete()
  }
})

it('crops away everything outside the page', () => {
  const photo = new cv.Mat(1200, 1200, cv.CV_8UC4, new cv.Scalar(0, 0, 0, 255))
  fill(photo, corners, [200, 200, 200, 255])
  const flat = flattenPage(cv, photo, corners)
  for (const [x, y] of [[0, 0], [flat.cols - 1, 0], [0, flat.rows - 1], [flat.cols - 1, flat.rows - 1]] as const) {
    expect(pixel(flat, x, y)[0]).toBeGreaterThan(190)
  }
  photo.delete()
  flat.delete()
})

it('whitens shadowed paper while keeping dark, faint, and red ink', () => {
  const width = 1200
  const page = new cv.Mat(1600, width, cv.CV_8UC4)
  // Paper that fades from bright to deep shadow.
  for (let x = 0; x < width; x += 1) {
    const shade = Math.round(210 - (x / width) * 130)
    cv.line(page, new cv.Point(x, 0), new cv.Point(x, 1599), new cv.Scalar(shade, shade * 0.98, shade * 0.92, 255), 1)
  }
  const ink = (y: number, color: number[]) => cv.line(page, new cv.Point(200, y), new cv.Point(500, y), new cv.Scalar(...color), 9)
  ink(300, [40, 40, 45, 255])
  ink(600, [125, 122, 115, 255]) // Pencil
  ink(900, [150, 45, 45, 255])
  const clean = cleanPage(cv, page)
  const at = (x: number, y: number) => pixel(clean, Math.round((x * clean.cols) / width), Math.round((y * clean.rows) / 1600))

  for (const x of [60, 400, 800, 1140]) for (const y of [100, 1200]) expect(Math.min(...at(x, y))).toBeGreaterThan(245)
  expect(Math.max(...at(350, 300))).toBeLessThan(60)
  expect(Math.max(...at(350, 600))).toBeLessThan(190)
  const [red, green, blue] = at(350, 900)
  expect(red - Math.max(green, blue)).toBeGreaterThan(50)
  page.delete()
  clean.delete()
})

it('keeps a picture, a pale blue line, and writing at the very edge, but not scraps of background', () => {
  const page = new cv.Mat(1200, 2000, cv.CV_8UC4, new cv.Scalar(170, 168, 160, 255))
  const box = (x: number, y: number, width: number, height: number, color: number[]) =>
    cv.rectangle(page, new cv.Point(x, y), new cv.Point(x + width - 1, y + height - 1), new cv.Scalar(...color, 255), -1)
  box(1500, 80, 260, 300, [120, 80, 60]) // Picture, in two tones
  box(1500, 230, 260, 150, [75, 85, 45])
  box(100, 700, 1700, 5, [125, 140, 165])
  box(0, 500, 60, 8, [40, 40, 45]) // A pen stroke that runs off the left side
  box(0, 0, 900, 14, [30, 20, 20]) // Dark background, above and to the right
  fill(page, [{ x: 1999, y: 200 }, { x: 1999, y: 1199 }, { x: 1960, y: 1199 }], [140, 30, 40, 255])
  const clean = cleanPage(cv, page)
  page.delete()

  const [skinRed, skinGreen, skinBlue] = pixel(clean, 1630, 150)
  expect(skinRed).toBeGreaterThan(120)
  expect(skinRed).toBeLessThan(235)
  expect(skinRed - skinBlue).toBeGreaterThan(40)
  expect(skinGreen).toBeGreaterThan(skinBlue)
  expect(Math.max(...pixel(clean, 1630, 300))).toBeLessThan(180)
  const line = pixel(clean, 900, 702)
  expect(line[0]).toBeLessThan(225)
  expect(line[2] - line[0]).toBeGreaterThan(15)
  expect(Math.max(...pixel(clean, 4, 504))).toBeLessThan(90)
  for (const [x, y] of [[400, 2], [400, 10], [1996, 700], [1985, 1150], [1000, 1000]] as const) {
    expect(Math.min(...pixel(clean, x, y)), `${x}, ${y}`).toBeGreaterThan(245)
  }
  clean.delete()
})

it('cleans tiny, blank, and dark pages without failing', () => {
  for (const [rows, cols, shade] of [[1, 1, 200], [1, 300, 200], [20, 20, 0], [900, 700, 255], [900, 700, 0]] as const) {
    const page = new cv.Mat(rows, cols, cv.CV_8UC4, new cv.Scalar(shade, shade, shade, 255))
    const clean = cleanPage(cv, page)
    expect(clean.cols).toBeGreaterThanOrEqual(cols)
    page.delete()
    clean.delete()
  }
})

it('whitens a page in uneven light, even with a picture and a finger on it', () => {
  const page = new cv.Mat(560, 1000, cv.CV_8UC4)
  for (let y = 0; y < 560; y += 1) {
    for (let x = 0; x < 1000; x += 1) {
      const light = 0.42 + 0.58 * Math.exp(-(((x - 520) / 420) ** 2) - ((y - 520) / 380) ** 2)
      const finger = ((x - 430) / 55) ** 2 + (y / 50) ** 2 < 1
      const picture = x > 800 && x < 920 && y > 40 && y < 160
      const [red, green, blue] = finger ? [150, 105, 90] : picture ? [70, 60, 50] : [205, 203, 198]
      page.data.set([red * light, green * light, blue * light, 255], (y * 1000 + x) * 4)
    }
  }
  const clean = cleanPage(cv, page)
  page.delete()
  const at = (x: number, y: number) => pixel(clean, Math.round((x * clean.cols) / 1000), Math.round((y * clean.rows) / 560))
  for (const [x, y] of [[60, 60], [60, 300], [60, 520], [250, 150], [600, 150], [700, 300], [950, 300], [940, 520], [500, 400]] as const) {
    expect(Math.min(...at(x, y)), `${x}, ${y}`).toBeGreaterThan(240)
  }
  expect(Math.max(...at(860, 100))).toBeLessThan(170)
  clean.delete()
})

it('removes scraps that wrap around corners, but keeps a printed bar with lettering', () => {
  const page = new cv.Mat(2000, 1500, cv.CV_8UC4, new cv.Scalar(200, 198, 192, 255))
  const box = (x: number, y: number, width: number, height: number, color: number[]) =>
    cv.rectangle(page, new cv.Point(x, y), new cv.Point(x + width - 1, y + height - 1), new cv.Scalar(...color, 255), -1)
  const framed = new cv.Mat(2000, 1500, cv.CV_8UC4, new cv.Scalar(200, 198, 192, 255))
  cv.rectangle(framed, new cv.Point(0, 0), new cv.Point(1499, 1999), new cv.Scalar(25, 18, 20, 255), 40)
  const unframed = cleanPage(cv, framed)
  for (const [x, y] of [[4, 4], [750, 4], [1495, 1000], [4, 1995], [750, 1995], [16, 600]] as const) {
    expect(Math.min(...pixel(unframed, x, y)), `${x}, ${y}`).toBeGreaterThan(245)
  }
  framed.delete()
  unframed.delete()

  box(0, 0, 1500, 60, [25, 35, 95])
  cv.putText(page, 'ANNUAL MEETING OF MEMBERS', new cv.Point(60, 48), cv.FONT_HERSHEY_SIMPLEX, 1.6, new cv.Scalar(240, 240, 240, 255), 5)
  const printed = cleanPage(cv, page)
  expect(Math.max(...pixel(printed, 1300, 30))).toBeLessThan(170)
  page.delete()
  printed.delete()
})

const sheet = () => new cv.Mat(2000, 1500, cv.CV_8UC4, new cv.Scalar(200, 198, 192, 255))
const block = (page: Mat, x: number, y: number, width: number, height: number, color: number[]) =>
  cv.rectangle(page, new cv.Point(x, y), new cv.Point(x + width - 1, y + height - 1), new cv.Scalar(...color, 255), -1)
const print = (page: Mat, text: string, x: number, y: number, size: number, shade: number) =>
  cv.putText(page, text, new cv.Point(x, y), cv.FONT_HERSHEY_SIMPLEX, size, new cv.Scalar(shade, shade, shade, 255), 5)

it('keeps solid shapes near a side that do not touch it', () => {
  const page = sheet()
  block(page, 20, 900, 40, 40, [0, 0, 0])
  block(page, 40, 15, 1420, 45, [25, 35, 95])
  print(page, 'ANNUAL MEETING', 60, 50, 1.1, 240)
  const clean = cleanPage(cv, page)
  page.delete()
  expect(Math.max(...pixel(clean, 40, 920))).toBeLessThan(90)
  expect(Math.max(...pixel(clean, 1300, 38))).toBeLessThan(170)
  clean.delete()
})

it.each(['INVOICE', 'BILL'])('keeps a full-width bar with only the word %s on it', (word) => {
  const page = sheet()
  block(page, 0, 0, 1500, 60, [25, 35, 95])
  print(page, word, 60, 48, 1.6, 240)
  const clean = cleanPage(cv, page)
  page.delete()
  expect(Math.max(...pixel(clean, 1300, 30))).toBeLessThan(170)
  clean.delete()
})

it('removes noisy, irregular scraps, even beside writing or only in a corner', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const page = sheet()
  for (let y = 0; y < 2000; y += 10) block(page, 0, y, Math.round(5 + random() * 20), 10, [60, 50, 45])
  block(page, 1450, 1950, 50, 50, [60, 50, 45])
  for (let y = 100; y < 1950; y += 45) print(page, 'HHHWWMMEEE', 34, y, 1.2, 30)
  const levels = page.data
  for (let i = 0; i < levels.length; i += 1) if (i % 4 < 3) levels[i] = levels[i]! + Math.round((random() * 2 - 1) * 12)
  const clean = cleanPage(cv, page)
  page.delete()
  for (let y = 5; y < 2000; y += 10) expect(Math.min(...pixel(clean, 2, y)), `2, ${y}`).toBeGreaterThan(240)
  expect(Math.min(...pixel(clean, 1490, 1990))).toBeGreaterThan(240)
  let darkest = 255
  for (let x = 36; x < 200; x += 1) darkest = Math.min(darkest, ...pixel(clean, x, 445))
  expect(darkest).toBeLessThan(90)
  clean.delete()
})

it('keeps the detail on a page full of photos', () => {
  const page = new cv.Mat(2000, 1500, cv.CV_8UC4, new cv.Scalar(200, 200, 200, 255))
  for (let y = 20; y < 1900; y += 245) {
    for (let x = 20; x < 1400; x += 245) {
      cv.rectangle(page, new cv.Point(x, y), new cv.Point(x + 209, y + 209), new cv.Scalar(60, 60, 60, 255), -1)
      cv.rectangle(page, new cv.Point(x + 80, y + 80), new cv.Point(x + 130, y + 130), new cv.Scalar(140, 140, 140, 255), -1)
    }
  }
  const clean = cleanPage(cv, page)
  page.delete()
  expect(pixel(clean, 20 + 245 * 2 + 105, 20 + 245 * 3 + 105)[0]).toBeLessThan(235)
  clean.delete()
})

it.each([
  ['red on black', [230, 40, 40], [20, 20, 20]],
  ['blue on black', [40, 90, 230], [20, 20, 20]],
  ['red on navy', [230, 40, 40], [25, 35, 95]],
  ['gold on green', [220, 180, 40], [20, 70, 40]],
  ['red on blue', [230, 40, 40], [40, 40, 200]],
])('keeps a printed bar with colored lettering: %s', (_, ink, bar) => {
  const page = new cv.Mat(2000, 1500, cv.CV_8UC4, new cv.Scalar(200, 198, 192, 255))
  cv.rectangle(page, new cv.Point(0, 0), new cv.Point(1499, 59), new cv.Scalar(...bar, 255), -1)
  cv.putText(page, 'INVOICE', new cv.Point(60, 48), cv.FONT_HERSHEY_SIMPLEX, 1.6, new cv.Scalar(...ink, 255), 5)
  const clean = cleanPage(cv, page)
  page.delete()
  expect(Math.min(...pixel(clean, 1300, 30))).toBeLessThan(170)
  clean.delete()
})

it.each(['bottom', 'right, with another sheet behind it'])('finds a page that runs off the photo at the %s', (side) => {
  const photo = new cv.Mat(800, 600, cv.CV_8UC4, new cv.Scalar(20, 18, 22, 255))
  const sheet = (points: number[], shade: number) => {
    const shape = cv.matFromArray(4, 1, cv.CV_32SC2, points)
    cv.fillConvexPoly(photo, shape, new cv.Scalar(shade, shade - 4, shade - 2, 255))
    shape.delete()
  }
  const wanted = side === 'bottom' ? [[70, 60], [540, 80], [520, 800], [50, 800]] : [[90, 70], [600, 90], [600, 700], [70, 720]]
  if (side === 'bottom') {
    sheet([70, 60, 540, 80, 517, 900, 47, 900], 195)
  } else {
    sheet([120, 40, 700, 60, 700, 670, 100, 690], 160)
    sheet([90, 70, 700, 94, 700, 697, 70, 720], 195)
  }
  const found = findPage(cv, photo)
  photo.delete()
  expect(found).toBeDefined()
  found!.forEach(({ x, y }, i) => expect(Math.hypot(x - wanted[i]![0]!, y - wanted[i]![1]!), `corner ${i}`).toBeLessThan(20))
})
