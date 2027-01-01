/** Everything the app keeps is in one database in this browser. */
const NAME = 'doctools'
const VERSION = 1
const STORES = ['documents', 'pages', 'pictures'] as const

let opening: Promise<IDBDatabase> | undefined

/** Waits for one request inside a transaction. */
export function ask<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION)
    // Later versions add their own step here, so that saved scans are carried over.
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) for (const name of STORES) request.result.createObjectStore(name)
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const forget = () => (opening = undefined)
      db.onclose = forget // The browser closed it, for example because site data was cleared.
      db.onversionchange = () => {
        db.close() // Otherwise a newer version of the app in another tab could not open it.
        forget()
      }
      resolve(db)
    }
  }).catch((error: unknown) => {
    opening = undefined // So that the next attempt starts over.
    throw error
  })
  return opening
}

function explain(error: unknown): Error {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'QuotaExceededError') return new Error('Storage is full, so this was not saved. Free some space and try again.')
  if (name === 'VersionError') return new Error('DocTools was updated. Reload the page.')
  // What Safari says when asked to keep a picture in a private window.
  if (name === 'UnknownError' && /blob/i.test((error as Error).message)) return new Error('This browser cannot keep pictures here. If this is a private window, open DocTools in a normal one.')
  if (error instanceof Error) return error
  return new Error('This browser could not open its storage.')
}

/** Runs `work` so that either all of its changes are saved or none are. Resolves once they are on disk. */
export async function transact<T>(mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  let tx: IDBTransaction | undefined
  try {
    tx = (await open()).transaction(STORES, mode, { durability: 'strict' })
    const saved = new Promise<void>((resolve, reject) => {
      tx!.oncomplete = () => resolve()
      tx!.onabort = () => reject(tx!.error ?? new Error('Saving was interrupted.'))
      // A failed request ends the transaction too, but Safari does not always go on to say so.
      tx!.onerror = ({ target }) => reject((target as IDBRequest).error)
    })
    saved.catch(() => {}) // Reported below, unless `work` fails first.
    const result = await work(tx)
    await saved
    return result
  } catch (error) {
    try {
      tx?.abort()
    } catch {
      // It had already ended.
    }
    // A full disk fails the whole transaction, and each request then only says "aborted".
    throw explain(tx?.error ?? error)
  }
}
