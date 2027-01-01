import { PLAIN, type Finish } from '../scanner/imaging/finish'
import type { Corners } from '../files/geometry'
import type { CleanPage } from '../scanner/imaging/messages'
import type { ExportSource } from '../scanner/export/files'
import { ask, transact } from './db'

export interface SavedDocument {
  id: string
  name: string
  created: number
  updated: number
  pageIds: string[]
}

export interface SavedPage extends Finish {
  id: string
  documentId: string
  /** The outline shown on the live camera when the photo was taken. */
  shown?: Corners | undefined
  /** Set once the page is cleaned up. */
  corners?: Corners | undefined
  /** Set if nobody has looked at corners that may well be wrong. */
  unsure?: boolean | undefined
  /** Set while the page waits to be cleaned up by itself. Counts the attempts that were started. */
  tries?: number | undefined
  /** The page that this newer photo takes the place of, once it is cleaned up. */
  replaces?: string | undefined
  /** Goes up with every saved change, so that late work never overwrites newer work. */
  revision: number
}

/**
 * `photo` is the original, from which a page can always be made again. The small ones show
 * the page in each look, and change only with its corners.
 */
type PictureKind = 'photo' | 'finished' | 'thumb' | 'small-clean' | 'small-original'

export interface ListedDocument extends SavedDocument {
  /** The first page, if it is finished. */
  thumb: Blob | undefined
  /** How many pages still have to be cleaned up. */
  unfinished: number
  /** Whether some of them will be cleaned up by themselves. */
  waiting: boolean
}

/** Said when the page being saved is not there any more. */
export class PageDeleted extends Error {}

/** Said when something newer was saved for a page. */
export class PageChanged extends Error {}

const GONE = 'This scan is no longer on this device.'

const pictureKey = (pageId: string, kind: PictureKind) => [pageId, kind]

export function defaultName(date: Date): string {
  const two = (part: number) => String(part).padStart(2, '0')
  const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  return `Scan ${day} ${two(date.getHours())}.${two(date.getMinutes())}`
}

interface NewPhoto {
  shown?: Corners | undefined
  /** Starts a new document if left out. */
  documentId?: string | undefined
  /** Lets the page be cleaned up by itself, without the user confirming its corners. */
  queued?: boolean
  /** The page in the same document that this one is a better photo of. */
  replaces?: string | undefined
}

/** Saves a new photo at the end of a document, or in a new one. It is safe from then on. */
export function addPhoto(photo: Blob, { shown, documentId, queued, replaces }: NewPhoto = {}): Promise<SavedPage> {
  const now = new Date()
  const id = documentId ?? crypto.randomUUID()
  const page: SavedPage = { ...PLAIN, id: crypto.randomUUID(), documentId: id, shown, revision: 0 }
  if (queued) page.tries = 0
  return transact('readwrite', async (tx) => {
    const documents = tx.objectStore('documents')
    const started = documentId
      ? await ask<SavedDocument | undefined>(documents.get(id))
      : { id, name: defaultName(now), created: +now, updated: +now, pageIds: [] }
    if (!started) throw new Error(GONE)
    const pageIds = [...started.pageIds]
    const old = replaces === undefined ? -1 : pageIds.indexOf(replaces)
    if (old >= 0) {
      page.replaces = replaces
      page.look = (await ask<SavedPage>(tx.objectStore('pages').get(replaces!))).look
    }
    pageIds.splice(old >= 0 ? old + 1 : pageIds.length, 0, page.id)
    documents.put({ ...started, updated: +now, pageIds }, id)
    tx.objectStore('pages').add(page, page.id)
    tx.objectStore('pictures').add(photo, pictureKey(page.id, 'photo'))
    return page
  })
}

/** Newest first. */
export function listDocuments(): Promise<ListedDocument[]> {
  return transact('readonly', async (tx) => {
    const documents = await ask<SavedDocument[]>(tx.objectStore('documents').getAll())
    const pages = await ask<SavedPage[]>(tx.objectStore('pages').getAll())
    const waiting = new Set(pages.filter(({ tries }) => tries !== undefined).map(({ documentId }) => documentId))
    const pictures = tx.objectStore('pictures')
    const listed = documents.map(async (document) => {
      const thumbs = document.pageIds.map((id) => ask(pictures.getKey(pictureKey(id, 'thumb'))))
      return {
        ...document,
        thumb: await ask<Blob | undefined>(pictures.get(pictureKey(document.pageIds[0]!, 'thumb'))),
        waiting: waiting.has(document.id),
        unfinished: (await Promise.all(thumbs)).filter((key) => key === undefined).length,
      }
    })
    return (await Promise.all(listed)).sort((a, b) => b.updated - a.updated)
  })
}

/** A document with a small picture of each page. Pages without one are not finished yet. */
export function openDocument(id: string) {
  return transact('readonly', async (tx) => {
    const document = await ask<SavedDocument | undefined>(tx.objectStore('documents').get(id))
    if (!document) throw new Error(GONE)
    const pages = document.pageIds.map(async (pageId) => {
      const { unsure = false, tries } = await ask<SavedPage>(tx.objectStore('pages').get(pageId))
      const thumb = await ask<Blob | undefined>(tx.objectStore('pictures').get(pictureKey(pageId, 'thumb')))
      return { id: pageId, thumb, unsure, waiting: tries !== undefined }
    })
    return { name: document.name, pages: await Promise.all(pages) }
  })
}

/** Changes a document inside a transaction. */
async function change(tx: IDBTransaction, id: string, changes: (now: SavedDocument) => Partial<SavedDocument>) {
  const documents = tx.objectStore('documents')
  const now = await ask<SavedDocument | undefined>(documents.get(id))
  if (!now) throw new Error(GONE)
  const next = { ...now, ...changes(now) }
  documents.put(next, id)
  return next
}

const LONGEST_NAME = 100

/** An empty name changes nothing. */
export function renameDocument(id: string, name: string): Promise<void> {
  const tidy = name.replace(/\p{Bidi_Control}/gu, '').replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME)
  return transact('readwrite', async (tx) => {
    await change(tx, id, (now) => ({ name: tidy || now.name }))
  })
}

/** Moves a page one place towards the start (-1) or the end (1). Tells where it is now, counted from 1. */
export function movePage(documentId: string, pageId: string, step: -1 | 1): Promise<{ place: number; count: number }> {
  return transact('readwrite', async (tx) => {
    const { pageIds } = await change(tx, documentId, ({ pageIds }) => {
      const from = pageIds.indexOf(pageId)
      const to = from + step
      if (from < 0 || to < 0 || to >= pageIds.length) return {}
      const moved = pageIds.filter((id) => id !== pageId)
      moved.splice(to, 0, pageId)
      return { pageIds: moved, updated: Date.now() }
    })
    return { place: pageIds.indexOf(pageId) + 1, count: pageIds.length }
  })
}

const MAX_TRIES = 2

/**
 * The next page that waits to be cleaned up, or undefined if there is none. The attempt is counted
 * before it starts, so that a page that crashes the browser is left to the user in the end.
 */
export function nextWaiting(): Promise<{ page: SavedPage; photo: Blob; last: boolean } | undefined> {
  return transact('readwrite', async (tx) => {
    const store = tx.objectStore('pages')
    const pages = new Map((await ask<SavedPage[]>(store.getAll())).map((page) => [page.id, page]))
    const documents = await ask<SavedDocument[]>(tx.objectStore('documents').getAll())
    for (const id of documents.sort((a, b) => b.updated - a.updated).flatMap(({ pageIds }) => pageIds)) {
      const page = pages.get(id)
      if (page?.tries === undefined) continue
      const tries = page.tries < MAX_TRIES ? page.tries + 1 : undefined
      const next = { ...page, tries }
      store.put(next, id)
      if (tries === undefined) continue
      const photo = await ask<Blob>(tx.objectStore('pictures').get(pictureKey(id, 'photo')))
      return { page: next, photo, last: tries === MAX_TRIES }
    }
    return undefined
  })
}

/** Takes back an attempt that failed for a reason that has nothing to do with the page. */
export function returnTry(pageId: string): Promise<void> {
  return transact('readwrite', async (tx) => {
    const page = await ask<SavedPage | undefined>(tx.objectStore('pages').get(pageId))
    if (page?.tries) tx.objectStore('pages').put({ ...page, tries: page.tries - 1 }, pageId)
  })
}

/** Whether any page waits to be cleaned up by itself. */
export function isWaiting(): Promise<boolean> {
  return transact('readonly', async (tx) => {
    const pages = await ask<SavedPage[]>(tx.objectStore('pages').getAll())
    return pages.some(({ tries }) => tries !== undefined)
  })
}

/** Notes that the user has seen a page with doubtful corners. */
export function markSeen(pageId: string): Promise<void> {
  return transact('readwrite', async (tx) => {
    const page = await ask<SavedPage | undefined>(tx.objectStore('pages').get(pageId))
    if (page) tx.objectStore('pages').put({ ...page, unsure: undefined }, pageId)
  })
}

/** Everything needed to show or edit a page, or undefined if it was deleted. */
export function openPage(pageId: string) {
  return transact('readonly', async (tx) => {
    const page = await ask<SavedPage | undefined>(tx.objectStore('pages').get(pageId))
    if (!page) return undefined
    const pictures = tx.objectStore('pictures')
    const [document, photo, finished, clean, original] = await Promise.all([
      ask<SavedDocument>(tx.objectStore('documents').get(page.documentId)),
      ask<Blob>(pictures.get(pictureKey(pageId, 'photo'))),
      ask<Blob | undefined>(pictures.get(pictureKey(pageId, 'finished'))),
      ask<Blob | undefined>(pictures.get(pictureKey(pageId, 'small-clean'))),
      ask<Blob | undefined>(pictures.get(pictureKey(pageId, 'small-original'))),
    ])
    return { page, document, photo, finished, previews: clean && original && { clean, original } }
  })
}

/** The finished pictures of a document, or of one of its pages. Unfinished pages are left out. */
export function readFinished(documentId: string, pageId?: string): Promise<ExportSource> {
  return transact('readonly', async (tx) => {
    const document = await ask<SavedDocument | undefined>(tx.objectStore('documents').get(documentId))
    if (!document || (pageId !== undefined && !document.pageIds.includes(pageId))) throw new Error(GONE)
    const { name, pageIds } = document
    const found = pageIds.map(async (id, i) => {
      if (pageId !== undefined && id !== pageId) return []
      const picture = await ask<Blob | undefined>(tx.objectStore('pictures').get(pictureKey(id, 'finished')))
      if (!picture) return []
      const { revision } = await ask<SavedPage>(tx.objectStore('pages').get(id))
      return [{ key: `${id} ${revision}`, number: i + 1, picture }]
    })
    const only = pageId === undefined ? undefined : pageIds.indexOf(pageId) + 1
    return { name, total: pageIds.length, only, pages: (await Promise.all(found)).flat() }
  })
}

/**
 * Saves a finished picture with the choices it was made from. `page` is the copy those choices started from.
 * If it is a new photo of another page, that one is deleted.
 */
export function saveFinished(
  page: SavedPage,
  changes: Finish & { corners: Corners; unsure?: boolean },
  pictures: { finished: Blob; thumb: Blob; previews?: CleanPage | undefined },
): Promise<SavedPage> {
  return transact('readwrite', async (tx) => {
    const pages = tx.objectStore('pages')
    const now = await ask<SavedPage | undefined>(pages.get(page.id))
    if (!now) throw new PageDeleted('This page was deleted in the meantime.')
    if (now.revision !== page.revision) throw new PageChanged('This page was changed in the meantime.')
    const { look, turns, corners, unsure } = changes
    const done = { tries: undefined, replaces: undefined, revision: now.revision + 1 }
    const next: SavedPage = { ...now, look, turns, corners, unsure, ...done }
    pages.put(next, page.id)
    const keep = (kind: PictureKind, picture: Blob) => tx.objectStore('pictures').put(picture, pictureKey(page.id, kind))
    keep('finished', pictures.finished)
    keep('thumb', pictures.thumb)
    if (pictures.previews) {
      keep('small-clean', pictures.previews.clean)
      keep('small-original', pictures.previews.original)
    }
    await change(tx, page.documentId, ({ pageIds }) => {
      const updated = Date.now()
      const old = now.replaces
      if (!old || !pageIds.includes(old)) return { updated }
      erase(tx, old)
      return { updated, pageIds: pageIds.filter((id) => id !== page.id).map((id) => (id === old ? page.id : id)) }
    })
    return next
  })
}

function erase(tx: IDBTransaction, pageId: string) {
  tx.objectStore('pages').delete(pageId)
  // Every kind of picture of this page: an array sorts after any text.
  tx.objectStore('pictures').delete(IDBKeyRange.bound([pageId], [pageId, []]))
}

/** Removes a page, and its document too if that was the only one. Tells how many pages are left. */
export function deletePage(pageId: string): Promise<number> {
  return transact('readwrite', async (tx) => {
    const page = await ask<SavedPage | undefined>(tx.objectStore('pages').get(pageId))
    if (!page) return 0
    erase(tx, pageId)
    const documents = tx.objectStore('documents')
    const document = await ask<SavedDocument>(documents.get(page.documentId))
    const pageIds = document.pageIds.filter((id) => id !== pageId)
    if (pageIds.length === 0) documents.delete(document.id)
    else documents.put({ ...document, pageIds, updated: Date.now() }, document.id)
    return pageIds.length
  })
}

/** Removes a document with all of its pages and pictures. */
export function deleteDocument(id: string): Promise<void> {
  return transact('readwrite', async (tx) => {
    const document = await ask<SavedDocument | undefined>(tx.objectStore('documents').get(id))
    for (const pageId of document?.pageIds ?? []) erase(tx, pageId)
    tx.objectStore('documents').delete(id)
  })
}
