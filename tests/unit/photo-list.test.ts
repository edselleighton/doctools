import { beforeEach, expect, test, vi } from 'vitest'

vi.mock('../../src/files/import', () => ({
  importPhoto: vi.fn(async (file: File) => {
    await new Promise((resolve) => setTimeout(resolve, 1))
    if (file.name === 'bad.jpg') throw new Error('Not a photo')
    return file
  }),
}))
vi.mock('../../src/files/canvas', () => ({ makeThumb: async (picture: Blob) => picture }))
let finish = () => {}
vi.mock('../../src/files/pdf', () => ({ makePdf: () => new Promise<Blob>((resolve) => (finish = () => resolve(new Blob(['%PDF'])))) }))

const { addPhotos, clearPhotos, dropPdf, makePhotoPdf, photoList, removePhoto } = await import('../../src/tools/photo-list')
const { working } = await import('../../src/news')
const files = (...names: string[]) => names.map((name) => new File([name], name))
const names = () => photoList.get().photos.map(({ name }) => name)

beforeEach(clearPhotos)

test('adds photos in order, also when more are added meanwhile, and lists the bad ones', async () => {
  void addPhotos(files('a.jpg', 'b.jpg'))
  await addPhotos(files('bad.jpg', 'c.jpg'))
  expect(names()).toEqual(['a.jpg', 'b.jpg', 'c.jpg'])
  expect(photoList.get()).toMatchObject({ skipped: ['bad.jpg: Not a photo'], opening: undefined })
  expect(working.get()).toBe(0)
})

test('leaves out photos still on their way when the list is cleared', async () => {
  const adding = addPhotos(files('a.jpg', 'b.jpg'))
  await vi.waitFor(() => expect(names()).toEqual(['a.jpg']), { interval: 1 })
  clearPhotos()
  await adding
  expect(names()).toEqual([])
  expect(working.get()).toBe(0)
})

test('holds off updates while it makes the PDF', async () => {
  await addPhotos(files('a.jpg'))
  const making = makePhotoPdf('a4')
  expect(working.get()).toBe(1)
  finish()
  await making
  expect(working.get()).toBe(0)
  expect(photoList.get().made?.save.name).toMatch(/^Photos .*\.pdf$/)
})

test.each([
  ['the paper', dropPdf],
  ['the photos', () => removePhoto(photoList.get().photos[0]!.id)],
])('drops a PDF that was being made when %s changed', async (_, change) => {
  await addPhotos(files('a.jpg', 'b.jpg'))
  const making = makePhotoPdf('a4')
  change()
  finish()
  await making
  expect(photoList.get().made).toBeUndefined()
})
