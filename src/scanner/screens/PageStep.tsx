import { useEffect, useRef, useState } from 'react'
import { explain } from '../../explain'
import { finishPage, makePreviews, makeThumb, type Finish } from '../imaging/finish'
import type { CleanPage } from '../imaging/messages'
import { deletePage, markSeen, openPage, PageDeleted, saveFinished, type SavedPage } from '../../store/documents'
import type { Tools } from '../tools'
import { ResultScreen } from './ResultScreen'

interface Props {
  tools: Tools
  pageId: string
  onMessage(message: string): void
  /** Reports a change that could not be saved, even once this screen is closed. */
  onFailed(error: unknown): void
  onBack(message?: string): void
  onAdjust(): void
  onRetake(): void
  /** Called when a newer photo has taken the place of this page. */
  onReplaced(pageId: string): void
  /** `all` is true when that was the only page, so that the document is gone too. */
  onDeleted(all: boolean): void
}

/** Shows a saved page, and saves every change to its look. */
export function PageStep({ tools, pageId, onMessage, onFailed, onBack, onAdjust, onRetake, onReplaced, onDeleted }: Props) {
  const [saved, setSaved] = useState<{ page: SavedPage; name: string; number: number; count: number; photo: Blob; finished: Blob; previews: CleanPage | undefined }>()
  const latest = useRef<SavedPage>(undefined)
  const cleaned = useRef<CleanPage>(undefined)
  const gone = useRef(false)

  useEffect(() => {
    gone.current = false
    async function load() {
      const saving = tools.saved(pageId)
      if (saving) {
        onMessage('Saving your last change…')
        await saving
        if (!gone.current) onMessage('')
      }
      const found = await openPage(pageId)
      if (gone.current) return
      const newer = !found && tools.replaced.get(pageId)
      if (newer) return onReplaced(newer)
      if (!found?.finished) return onBack('This scan is no longer on this device.')
      const { page, photo, finished, previews, document } = found
      latest.current = page
      if (page.unsure) {
        onMessage('Is the whole page there? If not, adjust the corners.')
        void markSeen(pageId).catch(() => {}) // It is then only asked once more.
      }
      if (tools.cleaned?.pageId === pageId) cleaned.current = tools.cleaned.page
      setSaved({ page, photo, finished, previews, name: document.name, number: document.pageIds.indexOf(pageId) + 1, count: document.pageIds.length })
    }
    load().catch((error: unknown) => {
      if (!gone.current) onBack(explain(error))
    })
    return () => {
      gone.current = true
    }
  }, [])

  /** The cleaned page is not kept with the scan, so a scan opened later is cleaned up again first. */
  async function getCleaned(photo: Blob): Promise<CleanPage> {
    if (cleaned.current) return cleaned.current
    if (!gone.current) onMessage('Preparing the page…')
    try {
      const page = await tools.run((scanner) => scanner.clean(photo, latest.current!.corners!))
      if (!gone.current) {
        tools.cleaned = { pageId, page }
        onMessage('Your page is ready.')
      }
      return (cleaned.current = page)
    } finally {
      // Once this screen is closed, the next one may already be using the scanner.
      if (!gone.current) tools.closeScanner()
    }
  }

  async function make(photo: Blob, { look, turns }: Finish): Promise<Blob> {
    const whole = await getCleaned(photo)
    const finished = await finishPage(whole, { look, turns })
    const thumb = await makeThumb(finished)
    // Scans from before there were previews get them now.
    const previews = saved!.previews ? undefined : await makePreviews(whole)
    const page = latest.current!
    latest.current = await saveFinished(page, { look, turns, corners: page.corners! }, { finished, thumb, previews })
    if (previews) setSaved((now) => now && { ...now, previews })
    return finished
  }

  async function remove() {
    try {
      onDeleted((await deletePage(pageId)) === 0)
    } catch (error) {
      onMessage(explain(error))
    }
  }

  if (!saved) return null
  return (
    <ResultScreen
      name={saved.count > 1 ? `${saved.name}, page ${saved.number} of ${saved.count}` : saved.name}
      page={saved.page}
      only={saved.count === 1}
      picture={saved.finished}
      previews={saved.previews}
      make={(finish) =>
        make(saved.photo, finish).catch(async (error: unknown) => {
          // Safari takes the photo away at once when its page is deleted, which looks like another problem.
          const found = await openPage(pageId).catch(() => null)
          throw found === undefined ? new PageDeleted() : error
        })
      }
      onWork={(work) => tools.track(pageId, work)}
      onMessage={onMessage}
      onFailed={onFailed}
      onAdjust={onAdjust}
      onRetake={onRetake}
      onDone={() => onBack()}
      onDelete={remove}
    />
  )
}
