import { expect, test } from 'vitest'
import { isHeic } from '../../src/files/import'

const file = (brand: string) => new Blob([new Uint8Array([0, 0, 0, 24]), brand, 'rest of the file'])

test('knows HEIC photos by what is in them, not by their name', async () => {
  for (const brand of ['ftypheic', 'ftypheix', 'ftypmif1', 'ftyphevc']) expect(await isHeic(file(brand)), brand).toBe(true)
  for (const brand of ['ftypavif', 'ftypmp42', 'JFIF    ']) expect(await isHeic(file(brand)), brand).toBe(false)
  expect(await isHeic(new Blob([]))).toBe(false)
})
