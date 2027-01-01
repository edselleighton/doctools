import { expect, test, vi } from 'vitest'

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ getDocument: vi.fn(), GlobalWorkerOptions: {} }))
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', () => ({ default: '' }))
const { explainPdf, fitScale } = await import('../../src/tools/pdf-engine')

test('draws pages at the size asked for, unless that is too much for a phone', () => {
  const a4 = [595, 842] as const
  expect(fitScale(...a4, 150)).toEqual({ scale: 150 / 72, reduced: false })
  expect(fitScale(...a4, 300)).toEqual({ scale: 300 / 72, reduced: false })
  const poster = fitScale(2384, 3370, 300) // A0.
  expect(poster.reduced).toBe(true)
  expect(2384 * 3370 * poster.scale ** 2).toBeCloseTo(16_000_000, -2)
  const strip = fitScale(100, 10_000, 300)
  expect(strip.scale * 10_000).toBeCloseTo(8192)
})

test('explains why a PDF cannot be opened', () => {
  const named = (name: string) => Object.assign(new Error('x'), { name })
  expect(explainPdf(named('PasswordException'))).toMatch(/locked with a password/)
  expect(explainPdf(named('InvalidPDFException'))).toMatch(/may be damaged/)
  expect(explainPdf(new Error('No worker'))).toBe('This PDF could not be opened. No worker')
})
