import { recall, remember } from './remember'
import { keepScans } from './storage'

/** What Chrome gives a page that can be installed. TypeScript does not know it, and Safari has nothing like it. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>
}

const DECLINED = 'install-declined'

let offer: InstallEvent | undefined
let declined = recall(DECLINED) !== null
let installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const listeners = new Set<() => void>()

function changed() {
  for (const listener of listeners) listener()
}

/** For `useSyncExternalStore`. */
export const installing = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  /** Whether to suggest installing the app. */
  suggested: () => offer !== undefined && !declined,
  /** Whether this is the installed app, or it was installed just now. */
  done: () => installed,
}

/** Listens for the browser's offer, which can come at any time, or never. */
export function watchInstall(): void {
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault() // The app has its own places for it.
    offer = event as InstallEvent
    changed()
  })
  addEventListener('appinstalled', () => {
    offer = undefined
    installed = true
    changed()
    void keepScans() // Browsers are more willing once the app is installed.
  })
}

/** Lets the browser ask the user. False if it cannot, and the user has to find it in the browser's menu. */
export async function install(): Promise<boolean> {
  const accepted = offer
  if (!accepted) return false
  offer = undefined // It can be used only once.
  changed()
  try {
    await accepted.prompt()
    return true
  } catch {
    return false
  }
}

/** Never suggests it again. The app's menu still has it. */
export function declineInstall(): void {
  declined = true
  remember(DECLINED, 'yes')
  changed()
}

/** Where to find it in the browser differs by the kind of device. */
export function deviceKind(): 'apple' | 'appleChrome' | 'android' | 'computer' {
  const { userAgent, maxTouchPoints } = navigator
  // With “Desktop site” on, an Android phone says that it is a Linux computer.
  if (/Android/.test(userAgent) || (/Linux/.test(userAgent) && maxTouchPoints > 0)) return 'android'
  if (/CriOS/.test(userAgent)) return 'appleChrome'
  // An iPad says that it is a Mac, but no Mac has a touch screen.
  return /iPhone|iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'apple' : 'computer'
}
