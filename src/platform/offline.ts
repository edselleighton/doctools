import { whileUnused } from './lock'

/** How often to look for a new version while the app stays open. */
const HOUR = 60 * 60 * 1000

/** How long a phone may take to change to a version that is already on it. */
const CHANGE_MS = 3000
const TRIED = 'update-tried'

let waiting: ServiceWorker | undefined
/** Whether the user asked for the new version. */
let asked = false
/** Whether a new version took over without that, late or because of another tab. Only a reload is missing. */
let changed = false
const listeners = new Set<() => void>()

/** Whether a newer version of the app is on the device, ready to be used. For `useSyncExternalStore`. */
export const updates = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  ready: () => changed || waiting !== undefined,
}

/**
 * Changes to a version that is already on the device before the app starts, when there is nothing
 * to interrupt. That reloads the page. Otherwise, or if any of it takes too long, the app can start.
 */
export async function changeAtStart(): Promise<void> {
  let started = false
  const enough = new Promise<void>((resolve) => setTimeout(resolve, CHANGE_MS)).then(() => void (started = true))

  async function change() {
    const container = navigator.serviceWorker as ServiceWorkerContainer | undefined
    if (!container?.controller) return
    const next = (await container.getRegistration())?.waiting
    if (!next) return sessionStorage.removeItem(TRIED)
    // It did not work the last time. The user can still ask for it.
    if (sessionStorage.getItem(TRIED)) return
    await whileUnused(async () => {
      if (started) return
      sessionStorage.setItem(TRIED, 'yes')
      container.addEventListener('controllerchange', () => started || location.reload(), { once: true })
      next.postMessage('update')
      await enough // The app must not start on a page that is about to go away.
    })
  }
  // If it fails, the version that is running works too.
  await Promise.race([change().catch(() => {}), enough])
}

/** Keeps the app on the device for use without internet, and looks for new versions. */
export async function workOffline(): Promise<void> {
  const container = navigator.serviceWorker as ServiceWorkerContainer | undefined
  if (!container) return
  // The first version kept on the device takes over by itself. Every later one was asked for.
  let started = container.controller !== null
  container.controller?.postMessage('tidy') // Not while changing versions, which the page would wait for.
  container.addEventListener('controllerchange', () => {
    if (started && asked) return location.reload()
    // Reloading now could interrupt the user.
    changed = started
    started = true
    for (const listener of listeners) listener()
  })
  try {
    const registration = await container.register('/sw.js', { updateViaCache: 'none' })
    const look = () => {
      waiting = container.controller && registration.waiting ? registration.waiting : undefined
      for (const listener of listeners) listener()
    }
    const follow = () => registration.installing?.addEventListener('statechange', look)
    registration.addEventListener('updatefound', follow)
    follow()
    look()

    let last = Date.now()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < HOUR) return
      last = Date.now()
      registration.update().catch(() => {}) // No internet, most likely.
    })
  } catch {
    // The app works all the same, but only with internet.
  }
}

/** Starts using the new version, which reloads the page. */
export function update(): void {
  if (changed) return location.reload()
  asked = true
  waiting?.postMessage('update')
  setTimeout(() => location.reload(), CHANGE_MS) // In case it is not heard.
}
