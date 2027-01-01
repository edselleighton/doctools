import { useEffect, useRef, useState } from 'react'
import { explain } from '../../explain'
import { makePictures } from '../imaging/finish'
import { WHOLE_PHOTO, type Corners } from '../../files/geometry'
import { chooseOutline } from '../imaging/tracking'
import { deletePage, openPage, saveFinished, type SavedPage } from '../../store/documents'
import type { Tools } from '../tools'
import { CropScreen } from './CropScreen'

interface Props {
  tools: Tools
  pageId: string
  /** A photo that was only just taken can be thrown away from here. */
  fresh: boolean
  onMessage(message: string): void
  /** Reports a change that could not be saved, once this screen is closed. */
  onFailedLate(error: unknown): void
  onBack(message?: string): void
  /** `first` is true if the page was never finished before. */
  onDone(first: boolean): void
}

interface Work {
  page: SavedPage
  photo: Blob
  corners: Corners
  message: string
  first: boolean
}

const ADJUST = 'Drag the corners to the edges of the page.'

/** Finds the page in a saved photo, lets the user correct its corners, and cleans it up. */
export function CropStep({ tools, pageId, fresh, onMessage, onFailedLate, onBack, onDone }: Props) {
  const [work, setWork] = useState<Work>()
  const [cleaning, setCleaning] = useState(false)
  // Set once the user has gone back. Whatever is still running is then dropped.
  const gone = useRef(false)

  async function load() {
    await tools.saved(pageId)
    const saved = await openPage(pageId)
    if (gone.current) return
    if (!saved) return onBack('This scan is no longer on this device.')
    const { page, photo, finished } = saved
    const first = !finished
    if (page.corners) return setWork({ page, photo, corners: page.corners, message: ADJUST, first })

    onMessage('Finding the page…')
    tools.scanner() // Stays open for the clean-up that follows.
    try {
      const corners = chooseOutline(page.shown, await tools.run((scanner) => scanner.locate(photo)))
      if (gone.current) return
      const message = corners ? `Page found. ${ADJUST}` : `No page edges were found. ${ADJUST}`
      setWork({ page, photo, corners: corners ?? WHOLE_PHOTO, message, first })
    } catch (error) {
      if (!gone.current) onBack(`${explain(error)}. Your photo was saved, so you can open it and try again.`)
    }
  }

  useEffect(() => {
    gone.current = false
    load().catch((error: unknown) => {
      if (!gone.current) onBack(explain(error))
    })
    return () => {
      gone.current = true
    }
  }, [])

  async function clean({ page, photo, first }: Work, corners: Corners) {
    let saving: Promise<unknown> | undefined
    setCleaning(true)
    onMessage('Cleaning up the page…')
    try {
      const cleaned = await tools.run((scanner) => scanner.clean(photo, corners))
      if (gone.current) return
      tools.closeScanner()
      const pictures = await makePictures(cleaned, page)
      if (gone.current) return
      tools.cleaned = undefined // Made from the corners that are now being replaced.
      saving = saveFinished(page, { look: page.look, turns: page.turns, corners }, pictures).then(() => {
        if (page.replaces) tools.replaced.set(page.replaces, pageId)
      })
      tools.track(pageId, saving)
      if (page.replaces) tools.track(page.replaces, saving) // Going back leads to the old page.
      await saving
      if (gone.current) return
      tools.cleaned = { pageId, page: cleaned }
      onDone(first)
    } catch (error) {
      if (gone.current) {
        if (saving) onFailedLate(error)
        return
      }
      tools.closeScanner()
      setWork({ page, photo, first, corners, message: explain(error) })
      setCleaning(false)
    }
  }

  async function discard() {
    try {
      await deletePage(pageId)
      onBack()
    } catch (error) {
      onMessage(explain(error))
    }
  }

  if (!work || cleaning) return null
  // The page may have been finished since, in another tab. It is then not thrown away so easily.
  const discards = fresh && work.first
  return (
    <CropScreen
      photo={work.photo}
      start={work.corners}
      message={work.message}
      leave={discards ? 'Discard' : 'Cancel'}
      onMessage={onMessage}
      onDone={(corners) => void clean(work, corners)}
      onBack={() => (discards ? void discard() : onBack())}
    />
  )
}
