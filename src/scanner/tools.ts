import { openScanner, type Scanner } from './imaging/client'
import type { CleanPage } from './imaging/messages'

/** What the steps of a scan share. Work can outlive the screen that started it, so it is looked after here. */
export function createTools(onSaved = () => {}) {
  let open: Scanner | undefined
  let jobs = 0
  /** Whether the open screen needs the scanner between jobs. */
  let held = false
  const saving = new Map<string, Promise<void>>()

  function opened(): Scanner {
    if (open?.ended()) open = undefined // It crashed.
    return (open ??= openScanner())
  }

  /** The scanner, kept open until `closeScanner`. */
  function scanner(): Scanner {
    held = true
    return opened()
  }

  /** Ends the scanner to give its memory back, once running jobs are done. */
  function closeScanner() {
    held = false
    if (jobs > 0) return
    open?.close()
    open = undefined
  }

  return {
    scanner,
    closeScanner,

    /** Runs a job, which may outlive its screen. The scanner closes after the last one, unless a screen holds it. */
    async run<T>(job: (scanner: Scanner) => Promise<T>): Promise<T> {
      const current = opened()
      jobs += 1
      try {
        return await job(current)
      } finally {
        jobs -= 1
        if (!held) closeScanner()
      }
    },

    /** The last page that was cleaned up, so that changing its look needs no second clean-up. */
    cleaned: undefined as { pageId: string; page: CleanPage } | undefined,

    /** Pages that a newer photo took the place of, and the new pages. */
    replaced: new Map<string, string>(),

    /** Notes that something about a page is being saved. */
    track(pageId: string, work: Promise<unknown>) {
      const all = Promise.allSettled([saving.get(pageId), work]).then(() => {
        if (saving.get(pageId) === all) saving.delete(pageId)
        onSaved()
      })
      saving.set(pageId, all)
    },

    /** Resolves once a page, or every page, is saved. Undefined if nothing is being saved. */
    saved(pageId?: string): Promise<unknown> | undefined {
      if (pageId !== undefined) return saving.get(pageId)
      return saving.size > 0 ? Promise.all(saving.values()) : undefined
    },
  }
}

export type Tools = ReturnType<typeof createTools>
