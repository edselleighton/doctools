import { beforeEach, expect, test, vi } from 'vitest'

/** Each page "drawn" takes this many bytes. */
const PAGE_BYTES = 100
let opened: { pages: number; draw: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }
vi.mock('../../src/tools/pdf-engine', () => ({
  openPdf: vi.fn(async (file: File) => {
    if (file.name === 'locked.pdf') throw new Error('This PDF is locked')
    return opened
  }),
}))
vi.stubGlobal('navigator', { userAgent: '', maxTouchPoints: 0 })
vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('localStorage', { getItem: (name: string) => (name === 'part-bytes' ? '350' : null), setItem() {} })

const { cancelPdf, choosePdf, dropPictures, makePictures, pdfJob } = await import('../../src/tools/pdf-job')
const { working } = await import('../../src/news')

const options = { type: 'jpg', dpi: 150 } as const
const file = (name = 'Report.pdf') => new File(['x'], name)

beforeEach(async () => {
  opened = {
    pages: 10,
    draw: vi.fn(async (page: number, { signal }: { signal: AbortSignal }) => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      signal.throwIfAborted()
      return { picture: new Blob(['x'.repeat(PAGE_BYTES)]), reduced: page === 2 }
    }),
    close: vi.fn(),
  }
  await choosePdf(file())
})

const made = () => {
  const job = pdfJob.get()
  if (job.step !== 'made') throw new Error(`Is ${job.step}: ${job.problem}`)
  return job
}

test('makes one picture as it is, and several as a zip', async () => {
  await makePictures([3], options)
  expect(made().made.save.name).toBe('Report - 03.jpg')
  await makePictures([1, 2, 3], options)
  expect(made()).toMatchObject({ pages: [1, 2, 3], rest: [], reduced: 1 })
  expect(made().made.save.name).toBe('Report.zip')
  expect(made().made.single.map(({ name }) => name)).toEqual(['Report - 01.jpg', 'Report - 02.jpg', 'Report - 03.jpg'])
  expect(working.get()).toBe(0)
})

test('stops when a part is full, and goes on with the rest', async () => {
  await makePictures([1, 2, 3, 4, 5, 6, 7], options)
  expect(made()).toMatchObject({ pages: [1, 2, 3, 4], rest: [5, 6, 7] })
  expect(made().made.save.name).toBe('Report - pages 1-4.zip')
  await makePictures(made().rest, options)
  expect(made()).toMatchObject({ pages: [5, 6, 7], rest: [] })
  expect(made().made.save.name).toBe('Report - pages 5-7.zip')
})

test('can be cancelled, and keeps the PDF open', async () => {
  const making = makePictures([1, 2, 3], options)
  await vi.waitFor(() => expect(pdfJob.get()).toMatchObject({ step: 'drawing', total: 3 }), { interval: 1 })
  cancelPdf()
  await making
  expect(pdfJob.get()).toEqual({ step: 'choosing', file: { name: 'Report.pdf', pages: 10 }, problem: undefined })
  expect(opened.close).not.toHaveBeenCalled()
  expect(working.get()).toBe(0)
  await makePictures([1], options)
  expect(made().pages).toEqual([1])
})

test('says what went wrong, and lets the choices be changed after that', async () => {
  opened.draw.mockRejectedValueOnce(new Error('Page 1 could not be saved as a picture.'))
  await makePictures([1], options)
  expect(pdfJob.get()).toMatchObject({ step: 'choosing', problem: 'Page 1 could not be saved as a picture.', file: { pages: 10 } })
  dropPictures()
  expect(pdfJob.get().problem).toBeUndefined()
})

test('closes the old PDF when another is chosen, also one that cannot be opened', async () => {
  await choosePdf(file('locked.pdf'))
  expect(opened.close).toHaveBeenCalledOnce()
  expect(pdfJob.get()).toEqual({ step: 'choosing', file: undefined, problem: 'This PDF is locked' })
})
