import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WHOLE_PHOTO } from '../../src/files/geometry'

type Store = typeof import('../../src/store/documents')
let store: Store

/** The same saved data with nothing in memory, as after a reload. */
async function reload() {
  vi.resetModules()
  store = await import('../../src/store/documents')
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  await reload()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const picture = (text: string) => new Blob([text], { type: 'image/jpeg' })
const made = (text: string) => ({ finished: picture(text), thumb: picture(`small ${text}`) })
const choices = { look: 'gray', turns: 1, corners: WHOLE_PHOTO } as const

function countAll() {
  return new Promise<number[]>((resolve) => {
    const request = indexedDB.open('doctools')
    request.onsuccess = async () => {
      const names = [...request.result.objectStoreNames]
      const tx = request.result.transaction(names)
      const counts = names.map((name) => new Promise<number>((done) => {
        const count = tx.objectStore(name).count()
        count.onsuccess = () => done(count.result)
      }))
      resolve(await Promise.all(counts))
      request.result.close()
    }
  })
}

it('names scans by the local date and time', () => {
  expect(store.defaultName(new Date(2026, 0, 5, 9, 7))).toBe('Scan 2026-01-05 09.07')
})

it('keeps a photo that was never finished', async () => {
  const { id } = await store.addPhoto(picture('photo'), { shown: WHOLE_PHOTO })
  await reload()
  const saved = (await store.openPage(id))!
  expect(await saved.photo.text()).toBe('photo')
  expect(saved.finished).toBeUndefined()
  expect(saved.page).toMatchObject({ look: 'color', turns: 0, revision: 0, shown: WHOLE_PHOTO })
  expect((await store.listDocuments())[0]).toMatchObject({ pageIds: [id], thumb: undefined, unfinished: 1 })
})

it('keeps a finished page with the choices it was made from', async () => {
  const page = await store.addPhoto(picture('photo'))
  await store.saveFinished(page, choices, made('gray'))
  await reload()
  const saved = (await store.openPage(page.id))!
  expect(saved.page).toMatchObject({ ...choices, revision: 1 })
  expect(await saved.photo.text()).toBe('photo')
  expect(await saved.finished!.text()).toBe('gray')
  expect(await (await store.listDocuments())[0]!.thumb!.text()).toBe('small gray')
})

it('keeps the small copies until the corners change, and deletes them with the page', async () => {
  const page = await store.addPhoto(picture('photo'))
  const small = (text: string) => ({ clean: picture(`${text} clean`), original: picture(`${text} original`) })
  const next = await store.saveFinished(page, choices, { ...made('first'), previews: small('first') })
  await store.saveFinished(next, choices, made('second'))
  const { previews } = (await store.openPage(page.id))!
  expect(await previews!.clean.text()).toBe('first clean')
  expect(await previews!.original.text()).toBe('first original')
  await store.deleteDocument(page.documentId)
  expect(await countAll()).toEqual([0, 0, 0])
})

it('refuses work based on an older copy of the page', async () => {
  const page = await store.addPhoto(picture('photo'))
  const next = await store.saveFinished(page, choices, made('first'))
  await expect(store.saveFinished(page, choices, made('late'))).rejects.toThrow('was changed')
  expect(await (await store.openPage(page.id))!.finished!.text()).toBe('first')
  await store.saveFinished(next, choices, made('second'))
  expect(await (await store.openPage(page.id))!.finished!.text()).toBe('second')
})

it('lists the latest changed first', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 })
  const first = await store.addPhoto(picture('a'))
  vi.setSystemTime(2000)
  const second = await store.addPhoto(picture('b'))
  const order = async () => (await store.listDocuments()).map(({ id }) => id)
  expect(await order()).toEqual([second.documentId, first.documentId])
  vi.setSystemTime(3000)
  await store.saveFinished(first, choices, made('a'))
  expect(await order()).toEqual([first.documentId, second.documentId])
})

it('deletes a document with everything in it, and nothing else', async () => {
  const gone = await store.addPhoto(picture('a'))
  const kept = await store.addPhoto(picture('b'))
  await store.saveFinished(gone, choices, made('a'))
  await store.saveFinished(kept, choices, made('b'))
  expect(await countAll()).toEqual([2, 2, 6])
  await store.deleteDocument(gone.documentId)
  expect(await countAll()).toEqual([1, 1, 3])
  expect(await store.openPage(gone.id)).toBeUndefined()
  await expect(store.saveFinished(gone, choices, made('late'))).rejects.toThrow(store.PageDeleted)
  await store.deleteDocument(gone.documentId)
  expect(await countAll()).toEqual([1, 1, 3])
})

/** A document with three pages, whose ids are returned. */
async function threePages() {
  const first = await store.addPhoto(picture('1'))
  const { documentId } = first
  const second = await store.addPhoto(picture('2'), { documentId })
  const third = await store.addPhoto(picture('3'), { documentId })
  return { documentId, ids: [first.id, second.id, third.id] as const, pages: [first, second, third] as const }
}
const order = async (documentId: string) => (await store.openDocument(documentId)).pages.map(({ id }) => id)

it('adds pages at the end, and says which are finished', async () => {
  const { documentId, ids, pages } = await threePages()
  await store.saveFinished(pages[1], choices, made('two'))
  await reload()
  const saved = await store.openDocument(documentId)
  expect(saved.pages.map(({ id }) => id)).toEqual(ids)
  expect(saved.pages.map(({ thumb }) => thumb !== undefined)).toEqual([false, true, false])
  expect((await store.listDocuments())[0]).toMatchObject({ unfinished: 2, thumb: undefined })
  await expect(store.addPhoto(picture('x'), { documentId: 'gone' })).rejects.toThrow('no longer')
  expect(await countAll()).toEqual([1, 3, 5])
})

it('moves a page one place, and stops at the ends', async () => {
  const { documentId, ids: [a, b, c] } = await threePages()
  await store.movePage(documentId, c, -1)
  expect(await order(documentId)).toEqual([a, c, b])
  await store.movePage(documentId, a, -1)
  await store.movePage(documentId, b, 1)
  expect(await order(documentId)).toEqual([a, c, b])
  // Quick taps are all counted.
  const places = await Promise.all([store.movePage(documentId, a, 1), store.movePage(documentId, a, 1)])
  expect(places).toEqual([{ place: 2, count: 3 }, { place: 3, count: 3 }])
  expect(await order(documentId)).toEqual([c, b, a])
})

it('deletes one page, and the document with its last page', async () => {
  const { documentId, ids: [a, b, c] } = await threePages()
  expect(await store.deletePage(b)).toBe(2)
  expect(await order(documentId)).toEqual([a, c])
  expect(await countAll()).toEqual([1, 2, 2])
  await store.deletePage(b)
  await store.deletePage(a)
  expect(await store.deletePage(c)).toBe(0)
  expect(await countAll()).toEqual([0, 0, 0])
  await expect(store.openDocument(documentId)).rejects.toThrow('no longer')
})

it('puts a new photo in the place of a page only when it is finished', async () => {
  const { documentId, ids: [a, b, c], pages } = await threePages()
  await store.saveFinished(pages[1], choices, made('two'))
  const discarded = await store.addPhoto(picture('new'), { documentId, replaces: b })
  await store.deletePage(discarded.id)
  expect(await order(documentId)).toEqual([a, b, c])
  const better = await store.addPhoto(picture('new'), { documentId, replaces: b })
  expect(better.look).toBe('gray') // The look that was chosen before.
  expect(await order(documentId)).toEqual([a, b, better.id, c])
  await reload()
  await store.movePage(documentId, b, -1) // The new one goes where the old one is by then.
  const saved = await store.saveFinished(better, choices, made('new'))
  expect(await order(documentId)).toEqual([better.id, a, c])
  expect(await store.openPage(b)).toBeUndefined()
  await store.saveFinished(saved, choices, made('newer'))
  expect(await order(documentId)).toEqual([better.id, a, c])
})

it('renames a document without changing its place in the list', async () => {
  const { documentId } = await store.addPhoto(picture('a'))
  const before = (await store.listDocuments())[0]!
  await store.renameDocument(documentId, '  Rent\u202E \n 2026  ')
  expect((await store.listDocuments())[0]).toMatchObject({ name: 'Rent 2026', updated: before.updated })
  await store.renameDocument(documentId, '   ')
  await store.renameDocument(documentId, 'x'.repeat(300))
  expect((await store.openDocument(documentId)).name).toHaveLength(100)
})

it('saves nothing at all when storage is full, and keeps the rest', async () => {
  const page = await store.addPhoto(picture('photo'))
  const put = IDBObjectStore.prototype.put
  const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (value instanceof Blob) throw new DOMException('full', 'QuotaExceededError')
    return put.call(this, value, key)
  })
  await expect(store.saveFinished(page, choices, made('new'))).rejects.toThrow('Storage is full')
  full.mockRestore()
  const saved = (await store.openPage(page.id))!
  expect(saved.page.revision).toBe(0)
  expect(saved.finished).toBeUndefined()
  await store.saveFinished(page, choices, made('new'))
})

it('opens again after the browser refused once', async () => {
  const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    throw new DOMException('no', 'SecurityError')
  })
  await expect(store.listDocuments()).rejects.toThrow()
  open.mockRestore()
  expect(await store.listDocuments()).toEqual([])
})
