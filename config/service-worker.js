/**
 * Keeps the app's own files on the device, so that it opens without internet. The build puts the
 * list of files in here, each with its checksum: a new version of the app is a new list.
 * Scans are not kept here but in the app's database.
 */
const FILES = '__FILES__'
/** Changes when the headers do, which are kept along with the files. */
const HEADERS = '__HEADERS__'

const CACHE = 'doctools-files'
const CHECKSUMS = new Map(FILES)
/** Files with the same content keep the same key, so an update fetches only what changed. */
const KEYS = new Map(FILES.map(([path, checksum]) => [path, `${path}?${encodeURIComponent(checksum + HEADERS)}`]))
/** Some servers say that a file depends on how it was asked for. These do not. */
const ANY = { ignoreVary: true }
/** How long finding a file on the device may take before the site is asked as well. */
const PATIENCE_MS = 3000

/** Whether this is the first version on the device, which has to take over the open page itself. */
let first = false

async function keep(cache, path) {
  const key = KEYS.get(path)
  if (await cache.match(key, ANY)) return
  // Fails if the file does not have the expected content, such as while a new version is still spreading.
  const response = await fetch(path, { cache: 'no-cache', integrity: CHECKSUMS.get(path) })
  if (!response.ok || response.redirected) throw new Error(`Could not keep ${path} (${response.status})`)
  await cache.put(key, response)
}

self.addEventListener('install', (event) => {
  first = !self.registration.active
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(FILES.map(([path]) => keep(cache, path)))))
})

// Pages that load meanwhile have to wait for this, so an update does nothing here.
self.addEventListener('activate', (event) => {
  if (first) event.waitUntil(self.clients.claim())
})

/** Removes the files of older versions, for the page with this id. */
async function tidy(id) {
  // A still newer version may be on its way. Its files are here too, so it tidies up later.
  if (self.registration.installing || self.registration.waiting) return
  // Another tab may still run an older version and need its files. A later start tidies up.
  const tabs = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
  if (tabs.some((tab) => tab.id !== id)) return
  const cache = await caches.open(CACHE)
  const wanted = new Set([...KEYS.values()].map((key) => new URL(key, location.origin).href))
  for (const { url } of await cache.keys()) {
    if (wanted.has(url)) continue
    if (self.registration.installing || self.registration.waiting) return // It started meanwhile, and may count on this file.
    await cache.delete(url, ANY)
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== location.origin) return
  const key = KEYS.get(pathname)
  // A page of an older version may ask for a file that only the device still has.
  if (!key && !pathname.startsWith('/assets/')) return // Everything else is left to the browser.
  async function find() {
    const cache = await caches.open(CACHE)
    // The names in this folder change with the content, so any file with the same name will do.
    if (!key) return (await cache.match(pathname, { ...ANY, ignoreSearch: true })) ?? fetch(request)
    const found = await cache.match(key, ANY)
    if (found) return found
    // It should be there. Put it back if the site still has it, or else take what there is.
    await keep(cache, pathname).catch(() => {})
    return (await cache.match(key, ANY)) ?? fetch(request)
  }
  /** The app must open even if the browser is stuck on its own storage. */
  async function answer() {
    const finding = find().catch(() => fetch(request))
    let timer
    const late = new Promise((resolve) => (timer = setTimeout(resolve, PATIENCE_MS)))
    // Without internet, or if the site no longer has the file, there is only one way.
    const asking = late.then(() => fetch(request)).then((response) => (response.ok ? response : finding), () => finding)
    return Promise.race([finding, asking]).finally(() => clearTimeout(timer))
  }
  event.respondWith(answer())
})

// A new version waits until the user agrees, so that nothing changes in the middle of a scan.
self.addEventListener('message', (event) => {
  if (event.data === 'update') void self.skipWaiting()
  if (event.data === 'tidy') event.waitUntil(tidy(event.source.id))
})
