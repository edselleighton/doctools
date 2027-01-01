import { readFileSync } from 'node:fs'
import type { Cv } from '../../src/scanner/imaging/page'
import { beforeAll, describe, expect, it } from 'vitest'
import { patchOpenCv } from '../../scripts/patch-opencv.mjs'
import { loadOpenCv, originalOpenCv } from '../support/opencv'

it('fails when OpenCV no longer looks as expected', () => {
  expect(() => patchOpenCv('var cv = {}')).toThrow('OpenCV patch')
})

describe('patched OpenCV', () => {
  let cv: Cv
  beforeAll(async () => {
    ;({ cv } = await loadOpenCv())
  }, 20_000)

  it('contains no code generation', () => {
    const code = patchOpenCv(readFileSync(originalOpenCv, 'utf8')).module
    expect(/new Function\(|new_\(Function/.test(code)).toBe(false)
    expect(code.length).toBeLessThan(1_000_000)
  })

  it('passes numbers, objects, and matrices in the right order', () => {
    const source = cv.matFromArray(2, 3, cv.CV_8UC1, [1, 2, 3, 4, 5, 6])
    const part = source.roi(new cv.Rect(1, 0, 2, 2))
    const flipped = new cv.Mat()
    cv.flip(part, flipped, 1)
    expect([source.rows, source.cols]).toEqual([2, 3])
    expect([...flipped.data]).toEqual([3, 2, 6, 5])
    const { minVal, maxVal, maxLoc } = (cv as any).minMaxLoc(source, new cv.Mat())
    expect({ minVal, maxVal, maxLoc }).toEqual({ minVal: 1, maxVal: 6, maxLoc: { x: 2, y: 1 } })
    for (const mat of [source, part, flipped]) mat.delete()
    expect(source.isDeleted()).toBe(true)
  })

  it('handles lists of matrices', () => {
    const source = cv.matFromArray(1, 2, cv.CV_8UC3, [1, 2, 3, 4, 5, 6])
    const channels = new cv.MatVector()
    cv.split(source, channels)
    expect(channels.size()).toBe(3)
    expect([...channels.get(2).data]).toEqual([3, 6])
    source.delete()
    channels.delete()
  })

  it('still rejects the wrong number of arguments', () => {
    const mat = new cv.Mat()
    expect(() => (mat as any).isContinuous(1)).toThrow('called with 1 arguments, expected 0')
    mat.delete()
  })
})
