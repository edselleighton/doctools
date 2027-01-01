import { expect, it } from 'vitest'
import type { Corners } from '../../src/files/geometry'
import { chooseOutline, cornerGap, follow, NO_TRACK, runsOff } from '../../src/scanner/imaging/tracking'

const at = (shift: number): Corners => [
  { x: 0.1 + shift, y: 0.1 },
  { x: 0.8 + shift, y: 0.1 },
  { x: 0.8 + shift, y: 0.9 },
  { x: 0.1 + shift, y: 0.9 },
]

it('shows a page at once and smooths small shakes', () => {
  const first = follow(NO_TRACK, at(0))
  expect(first.outline).toEqual(at(0))
  expect(follow(first, at(0.02)).outline![0].x).toBeCloseTo(0.11)
})

it('ignores a single odd frame but follows a page that really moved', () => {
  const once = follow({ outline: at(0), misses: 0 }, at(0.15))
  expect(once.outline).toEqual(at(0))
  expect(follow(once, at(0.01)).moved).toBeUndefined()
  expect(follow(once, at(0.16)).outline).toEqual(at(0.16))
})

it('lets go of the old place when frames keep disagreeing', () => {
  let track = follow(NO_TRACK, at(0))
  for (let i = 0; i < 8; i += 1) track = follow(track, at(i % 2 ? 0.19 : -0.19))
  expect(cornerGap(track.outline!, at(0))).toBeGreaterThan(0.12)
})

it('keeps the outline through a few missed frames, then drops it', () => {
  let track = follow(NO_TRACK, at(0))
  for (let i = 0; i < 7; i += 1) track = follow(track, undefined)
  expect(track.outline).toEqual(at(0))
  expect(follow(track, at(0)).misses).toBe(0)
  expect(follow(track, undefined).outline).toBeUndefined()
})

it('crops to the outline that was shown, sharpened only by a near match', () => {
  expect(chooseOutline(at(0), at(0.01))).toEqual(at(0.01))
  expect(chooseOutline(at(0), at(0.15))).toEqual(at(0))
  expect(chooseOutline(at(0), undefined)).toEqual(at(0))
  expect(chooseOutline(undefined, at(0))).toEqual(at(0))
  expect(chooseOutline(undefined, undefined)).toBeUndefined()
})

it('notices when the page runs off the picture', () => {
  expect(runsOff(at(0))).toBe(false)
  expect(runsOff(at(0.195))).toBe(true)
  expect(runsOff(at(-0.1))).toBe(true)
})
