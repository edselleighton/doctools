import { expect, it } from 'vitest'
import { fitSize, flatSize, isUsable, looksLikePage, moveCorner, orderCorners, WHOLE_PHOTO, type Corners } from '../../src/files/geometry'

const page: Corners = [{ x: 10, y: 0 }, { x: 90, y: 5 }, { x: 100, y: 200 }, { x: 0, y: 190 }]

it('uses the longer of each pair of opposite edges', () => {
  expect(flatSize([{ x: 10, y: 0 }, { x: 90, y: 0 }, { x: 100, y: 200 }, { x: 0, y: 200 }])).toEqual({ width: 100, height: 200 })
})

it('rejects corners that enclose nothing', () => {
  const same = { x: 5, y: 5 }
  expect(() => flatSize([same, same, same, same])).toThrow('too close together')
})

it('orders corners from any starting point and direction', () => {
  const [a, b, c, d] = page
  expect(orderCorners([c, a, d, b])).toEqual(page)
  expect(orderCorners([b, a, d, c])).toEqual(page)
})

it('accepts slanted pages and rejects sharp shapes', () => {
  expect(looksLikePage(page)).toBe(true)
  expect(looksLikePage([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 60, y: 40 }, { x: 40, y: 40 }])).toBe(false)
})

it('shrinks only photos that are too large, keeping their shape', () => {
  expect(fitSize(1280, 720)).toEqual({ width: 1280, height: 720 })
  const { width, height } = fitSize(8000, 6000)
  expect(width).toBeLessThanOrEqual(3000)
  expect(width * height).toBeLessThanOrEqual(8_000_000)
  expect(width / height).toBeCloseTo(4 / 3, 2)
})

it('keeps a moved corner inside the photo and leaves the others alone', () => {
  const moved = moveCorner(WHOLE_PHOTO, 1, { x: 1.4, y: -0.2 })
  expect(moved[1]).toEqual({ x: 1, y: 0 })
  expect(moved.filter((_, i) => i !== 1)).toEqual(WHOLE_PHOTO.filter((_, i) => i !== 1))
})

it('accepts only corners that form a page', () => {
  const [a, b, c, d] = WHOLE_PHOTO
  expect(isUsable(WHOLE_PHOTO)).toBe(true)
  expect(isUsable([b, a, c, d])).toBe(false) // Crossed
  expect(isUsable([b, a, d, c])).toBe(false) // Mirrored
  expect(isUsable([a, a, c, d])).toBe(false) // Two corners in one place
  expect(isUsable([a, b, { x: 0.3, y: 0.3 }, d])).toBe(false) // Dented
})
