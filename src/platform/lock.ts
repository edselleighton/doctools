/** Held by the tab that has the scanner open. */
const NAME = 'doctools-scanner'
/** Shared by every tab that has the app open. */
const OPEN = 'doctools-open'
const PATIENCE_MS = 400

/** Does something while no tab uses the app, and keeps others from starting. Skips it if one does. */
export async function whileUnused(work: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return
  await navigator.locks.request(OPEN, { signal: AbortSignal.timeout(PATIENCE_MS) }, work).catch(() => {})
}

/** Notes that this tab uses the app, until it closes. */
export function noteOpen(): void {
  void navigator.locks?.request(OPEN, { mode: 'shared' }, () => new Promise(() => {})).catch(() => {})
}

/**
 * Lets one tab use the scanner at a time, since two could undo each other's work.
 * Tells `onChange` whether this tab may. If not, it takes over by itself once the other
 * tab closes, or at once with `takeOver`.
 */
export function holdOneTab(onChange: (mine: boolean) => void) {
  if (!navigator.locks) {
    onChange(true)
    return { takeOver() {}, stop() {} }
  }

  let current: AbortController | undefined
  let release = () => {}
  let stopped = false

  function request(steal: boolean) {
    current?.abort() // Leaves the queue, if this tab was waiting in it.
    const waiting = (current = new AbortController())
    // A page being reloaded takes a moment to let go, so do not call that another tab.
    const late = setTimeout(() => stopped || onChange(false), PATIENCE_MS)
    navigator.locks
      .request(NAME, steal ? { steal: true } : { signal: waiting.signal }, () => {
        clearTimeout(late)
        if (stopped) return
        onChange(true)
        return new Promise<void>((resolve) => (release = resolve))
      })
      .catch(() => {
        clearTimeout(late)
        // Another tab took over. Wait for it to close.
        if (!stopped && !waiting.signal.aborted) {
          onChange(false)
          // Not at once: Safari also refuses while the page is being closed, and would go round for ever.
          setTimeout(() => stopped || current !== waiting || request(false))
        }
      })
  }

  request(false)
  return {
    takeOver: () => request(true),
    stop() {
      stopped = true
      current?.abort()
      release()
    },
  }
}
