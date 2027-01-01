import { describe, expect, test } from 'vitest'
import { readRanges, writeRanges } from '../../src/tools/page-ranges'

describe('reading page choices', () => {
  test.each([
    ['5', [5]],
    ['1-3, 5', [1, 2, 3, 5]],
    ['1 - 3;5', [1, 2, 3, 5]],
    ['1–3', [1, 2, 3]], // As phones like to type it.
    ['10-', [10, 11, 12]],
    ['12-', [12]],
    ['9-7', [7, 8, 9]],
    ['5, 2, 5, 1-2', [1, 2, 5]],
    ['3,,4,', [3, 4]],
  ])('%s', (text, pages) => expect(readRanges(text, 12)).toEqual({ pages }))

  test.each([
    ['', /^Type the pages/],
    [' , ', /^Type the pages/],
    ['0', /no page 0/],
    ['13', /no page 13/],
    ['10-20', /no page 20/],
    ['14-', /no page 14/],
    ['-3', /not a page or a range/],
    ['one', /“one” is not/],
    ['1.5', /not a page or a range/],
    ['99999999999', /not a page or a range/],
  ])('complains about "%s"', (text, problem) => expect(readRanges(text, 12)).toEqual({ problem: expect.stringMatching(problem) }))

  test('knows a PDF of one page', () => expect(readRanges('2', 1)).toEqual({ problem: 'This PDF has only 1 page.' }))
})

test('writes page choices as short as possible', () => {
  expect(writeRanges([1, 2, 3, 5, 8, 9])).toBe('1-3, 5, 8-9')
  expect(writeRanges([])).toBe('')
  expect(readRanges(writeRanges([2, 4, 5, 6]), 9)).toEqual({ pages: [2, 4, 5, 6] })
})
