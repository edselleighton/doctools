import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WHOLE_PHOTO } from '../../src/files/geometry'

let toolsWork = true
let scanners = 0
vi.mock('../../src/scanner/imaging/client', () => ({
  openScanner: () => {
    scanners += 1
    return {
      find: async () => {
        if (!toolsWork) throw new Error('No tools')
      },
      ended: () => false,
      close: () => {},
    }
  },
}))

type Work = NonNullable<Parameters<typeof import('../../src/scanner/queue')['createQueue']>[0]['work']>
const picture = (text: string) => new Blob([text])
const good: Awaited<ReturnType<Work>> = {
  corners: WHOLE_PHOTO,
  unsure: false,
  pictures: { finished: picture('f'), thumb: picture('t'), previews: { clean: picture('c'), original: picture('o') } },
}

/** The app as after a reload, with the same saved data. */
async function open(work: Work) {
  vi.resetModules()
  const store = await import('../../src/store/documents')
  const { createTools } = await import('../../src/scanner/tools')
  const { createQueue } = await import('../../src/scanner/queue')
  const problems: string[] = []
  const queue = createQueue({ tools: createTools(), work, onChange: () => {}, onProblem: (error) => problems.push((error as Error).message) })
  return { store, queue, problems }
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  vi.stubGlobal('ImageData', class {})
  toolsWork = true
  scanners = 0
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const waiting = async (store: typeof import('../../src/store/documents')) => (await store.listDocuments()).map(({ waiting, unfinished }) => [waiting, unfinished])

it('works through every page in order, with one scanner, and leaves other photos alone', async () => {
  const seen: string[] = []
  const { store, queue } = await open(async (_, page) => (seen.push(page.id), good))
  const first = await store.addPhoto(picture('1'), { queued: true })
  const { documentId } = first
  const own = await store.addPhoto(picture('2'), { documentId })
  const third = await store.addPhoto(picture('3'), { documentId, queued: true })
  await queue.start()
  expect(seen).toEqual([]) // Paused at first.
  queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[false, 1]]))
  expect(seen).toEqual([first.id, third.id])
  expect((await store.openPage(own.id))!.finished).toBeUndefined()
  expect(scanners).toBe(1)
})

it('tries a page twice, then goes on with the others and says so once', async () => {
  let bad = ''
  let tries = 0
  const { store, queue, problems } = await open(async (_, page) => {
    if (page.id === bad) {
      tries += 1
      throw new Error('Too dark')
    }
    return good
  })
  const { id, documentId } = await store.addPhoto(picture('1'), { queued: true })
  bad = id
  await store.addPhoto(picture('2'), { documentId, queued: true })
  queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[false, 1]]))
  expect(tries).toBe(2)
  expect(problems).toEqual(['Too dark'])
})

it('goes on after a reload, but not for ever with a page that ends the app each time', async () => {
  let started = 0
  const crash: Work = () => (started += 1, new Promise(() => {}))
  const app = await open(crash)
  await app.store.addPhoto(picture('1'), { queued: true })
  app.queue.pause(false)
  await vi.waitFor(() => expect(started).toBe(1))
  ;(await open(crash)).queue.pause(false)
  await vi.waitFor(() => expect(started).toBe(2))
  const last = await open(crash)
  last.queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(last.store)).toEqual([[false, 1]]))
  expect(started).toBe(2)
})

it('does not count it against a page that the tools could not be loaded', async () => {
  toolsWork = false
  const { store, queue, problems } = await open(async () => good)
  await store.addPhoto(picture('1'), { queued: true })
  for (let i = 1; i <= 3; i += 1) {
    queue.pause(false)
    await vi.waitFor(() => expect(problems).toHaveLength(i))
  }
  toolsWork = true
  queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[false, 0]]))
})

it('keeps every page waiting while storage is full', async () => {
  let full = true
  const { store, queue, problems } = await open(async () => good)
  const { documentId } = await store.addPhoto(picture('1'), { queued: true })
  await store.addPhoto(picture('2'), { documentId, queued: true })
  const put = IDBObjectStore.prototype.put
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    if (full && value instanceof Blob) throw new DOMException('full', 'QuotaExceededError')
    return put.call(this, value, key)
  })
  for (let i = 1; i <= 3; i += 1) {
    queue.pause(false)
    await vi.waitFor(() => expect(problems).toHaveLength(i))
  }
  expect(problems[0]).toContain('Storage is full')
  expect(await waiting(store)).toEqual([[true, 2]])
  full = false
  queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[false, 0]]))
})

it('says nothing about a page that was deleted, or finished in another tab, meanwhile', async () => {
  let meanwhile = async (_: string) => {}
  const { store, queue, problems } = await open(async (_, page) => (await meanwhile(page.id), good))
  const { documentId, ...first } = await store.addPhoto(picture('1'), { queued: true })
  await store.addPhoto(picture('2'), { documentId, queued: true })
  meanwhile = async (id) => {
    if (id === first.id) await store.deletePage(id)
    else await store.saveFinished((await store.openPage(id))!.page, { look: 'color', turns: 0, corners: WHOLE_PHOTO }, good.pictures)
  }
  queue.pause(false)
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[false, 0]]))
  await vi.waitFor(async () => expect((await store.openDocument(documentId)).pages).toHaveLength(1))
  expect(problems).toEqual([])
})

it('stops after the page at hand when paused', async () => {
  let finish = () => {}
  let started = 0
  const { store, queue } = await open(() => (started += 1, new Promise((resolve) => (finish = () => resolve(good)))))
  const { documentId } = await store.addPhoto(picture('1'), { queued: true })
  await store.addPhoto(picture('2'), { documentId, queued: true })
  queue.pause(false)
  await vi.waitFor(() => expect(started).toBe(1))
  queue.pause(true)
  finish()
  await vi.waitFor(async () => expect(await waiting(store)).toEqual([[true, 1]]))
  expect(started).toBe(1)
  queue.pause(false)
  await vi.waitFor(() => expect(started).toBe(2))
})

it('can be stopped, once the page it is working on is saved', async () => {
  let finish = () => {}
  const { store, queue } = await open(() => new Promise((resolve) => (finish = () => resolve(good))))
  const { documentId } = await store.addPhoto(picture('1'), { queued: true })
  await store.addPhoto(picture('2'), { documentId, queued: true })
  queue.pause(false)
  await vi.waitFor(async () => expect((await store.listDocuments())[0]!.waiting).toBe(true))
  await new Promise((resolve) => setTimeout(resolve, 50))
  let stopped = false
  const stopping = queue.stop().then(() => (stopped = true))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(stopped).toBe(false)
  finish()
  await stopping
  queue.pause(false) // Opening another screen does not start it again.
  await queue.start()
  expect(await waiting(store)).toEqual([[true, 1]])
})
