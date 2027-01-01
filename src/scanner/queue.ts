import type { CleanPage } from './imaging/messages'
import { makePictures } from './imaging/finish'
import { WHOLE_PHOTO } from '../files/geometry'
import { chooseOutline, isSure } from './imaging/tracking'
import type { Scanner } from './imaging/client'
import { isWaiting, nextWaiting, PageChanged, PageDeleted, returnTry, saveFinished, type SavedPage } from '../store/documents'
import type { Tools } from './tools'

async function cleanUp(scanner: Scanner, page: SavedPage, photo: Blob) {
  const found = await scanner.locate(photo)
  const corners = chooseOutline(page.shown, found) ?? WHOLE_PHOTO
  const cleaned: CleanPage = await scanner.clean(photo, corners)
  return { corners, unsure: !isSure(page.shown, found), pictures: await makePictures(cleaned, page) }
}

interface Options {
  tools: Tools
  /** Called after every page, whether it worked or not. */
  onChange(): void
  onProblem(error: unknown): void
  work?: typeof cleanUp
}

/**
 * Cleans up photos that were taken or picked several at a time, one after another, on whatever
 * screen the user is. What still waits is known from storage, so it goes on after a reload.
 */
export function createQueue({ tools, onChange, onProblem, work = cleanUp }: Options) {
  let paused = true
  let stopped = false
  let running = false
  let current = Promise.resolve()
  /** Set when there may be more to do than the current round knows of. */
  let again = false

  /** Goes on until nothing waits. Ends early with an error, after which a new scanner is used. */
  async function round(scanner: Scanner) {
    // Checks that the tools can be loaded at all, which is not a page's fault.
    await scanner.find(new ImageData(64, 64))
    while (!paused) {
      const next = await nextWaiting()
      if (!next) return
      const { page, photo, last } = next
      try {
        const { corners, unsure, pictures } = await work(scanner, page, photo).catch((error: unknown) => {
          if (last) onProblem(error)
          throw new Failed()
        })
        const saving = saveFinished(page, { look: page.look, turns: page.turns, corners, unsure }, pictures)
        tools.track(page.id, saving)
        await saving
      } catch (error) {
        // Deleted by the user, or already cleaned up by another tab.
        if (error instanceof PageDeleted || error instanceof PageChanged) continue
        // Storage is full, most likely. Every other page would fail too, so they all go on waiting.
        if (!(error instanceof Failed)) await returnTry(page.id).catch(() => {})
        throw error
      } finally {
        onChange()
      }
    }
  }

  function start() {
    again = true
    if (!running) current = goOn()
    return current
  }

  async function goOn() {
    running = true
    try {
      while (again && !paused) {
        again = false
        // Keeps the tools from being loaded when there is nothing to do.
        if (!(await isWaiting())) break
        try {
          await tools.run(round)
        } catch (error) {
          if (!(error instanceof Failed)) throw error
          again = true
        }
      }
    } catch (error) {
      onProblem(error) // Tried again when the next screen opens, or when a waiting page is tapped.
    } finally {
      running = false
      onChange() // A page may have been given up since the last change.
    }
  }

  return {
    /** Looks for waiting pages, unless paused. */
    start,
    /** While the camera is open, the scanner is needed to follow the page. */
    pause(on: boolean) {
      paused = on || stopped
      if (!paused) void start()
    },
    /** Starts no other page, for good. Resolves once the current one is done. */
    stop() {
      paused = stopped = true
      return current
    },
  }
}

/** One page did not work out. */
class Failed extends Error {}
