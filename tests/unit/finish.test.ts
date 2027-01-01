import { expect, it } from 'vitest'
import { applyLook, type Look } from '../../src/scanner/imaging/finish'

const colors = [255, 255, 255, 255, 200, 30, 30, 255, 150, 170, 220, 255, 20, 20, 20, 255]
const look = (name: Look) => {
  const pixels = Uint8ClampedArray.from(colors)
  applyLook(pixels, name)
  return [...pixels]
}

it('leaves color pages alone', () => {
  expect(look('color')).toEqual(colors)
  expect(look('original')).toEqual(colors)
})

it('turns colors into matching shades of gray', () => {
  expect(look('gray')).toEqual([255, 255, 255, 255, 81, 81, 81, 255, 170, 170, 170, 255, 20, 20, 20, 255])
})

it('leaves only black ink on white paper', () => {
  expect(look('ink')).toEqual([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255])
})
