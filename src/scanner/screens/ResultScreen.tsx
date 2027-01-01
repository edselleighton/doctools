import { useEffect, useRef, useState } from 'react'
import { drawPreview, type Finish, type Look } from '../imaging/finish'
import type { CleanPage } from '../imaging/messages'
import { PageDeleted, type SavedPage } from '../../store/documents'
import { Ask } from './Ask'
import { Icon } from './Icon'
import { SaveSheet } from './SaveSheet'

interface Props {
  name: string
  /** Whether the document has no other pages. */
  only: boolean
  /** The saved picture, and the page with the choices it was made from. */
  picture: Blob
  page: SavedPage
  /** Small copies of the page for showing each look. */
  previews: CleanPage | undefined
  /** Makes and saves the picture for other choices. */
  make(finish: Finish): Promise<Blob>
  /** Reports the work under way. It carries on when this screen closes. */
  onWork(work: Promise<void>): void
  onMessage(message: string): void
  /** Reports a change that could not be saved, even once this screen is closed. */
  onFailed(error: unknown): void
  onAdjust(): void
  onRetake(): void
  onDone(): void
  onDelete(): Promise<void>
}

const LOOKS: [Look, string][] = [
  ['color', 'Color'],
  ['gray', 'Grayscale'],
  ['ink', 'Black & white'],
  ['original', 'Original'],
]

const same = (a: Finish | undefined, b: Finish) => a?.look === b.look && a.turns === b.turns

function Preview({ small, finish: { look, turns } }: { small: CleanPage; finish: Finish }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let current = true
    // Without its picture, a choice still has its name.
    drawPreview(canvas.current!, small, { look, turns }, () => current).catch(() => {})
    return () => {
      current = false
    }
  }, [small, look, turns])
  return <canvas ref={canvas} aria-hidden="true" />
}

export function ResultScreen({ name, only, picture, page, previews, make, onWork, onMessage, onFailed, onAdjust, onRetake, onDone, onDelete }: Props) {
  const [finish, setFinish] = useState<Finish>({ look: page.look, turns: page.turns })
  // The address and the choices it was made for change together, so that they always match.
  const [shown, setShown] = useState<{ url: string; finish: Finish }>()
  const url = shown?.url
  const ready = same(shown?.finish, finish)

  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)

  const wanted = useRef(finish)
  const made = useRef(finish)
  const open = useRef(false)
  useEffect(() => {
    open.current = true
    setShown({ url: URL.createObjectURL(picture), finish: made.current })
    return () => {
      open.current = false
    }
  }, [])

  useEffect(() => {
    if (url) return () => URL.revokeObjectURL(url)
  }, [url])

  // One picture at a time, skipping choices already replaced: phones have little memory.
  const work = useRef(Promise.resolve())
  function choose(next: Finish) {
    wanted.current = next
    setFinish(next)
    work.current = work.current.then(async () => {
      if (wanted.current !== next || same(made.current, next)) return
      try {
        const blob = await make(next)
        made.current = next
        if (open.current) setShown({ url: URL.createObjectURL(blob), finish: next })
      } catch (error) {
        if (wanted.current !== next || error instanceof PageDeleted) return
        // Reported apart from the status text, which the next screen may replace before it is seen.
        onFailed(error)
        if (!open.current) return
        choose(made.current) // Back to what is shown and saved.
        onMessage('')
      }
    })
    onWork(work.current)
  }

  function rotate() {
    const turns = (finish.turns + 1) % 4
    onMessage(turns === 0 ? 'The page is back to how it was scanned.' : `Page turned ${turns * 90} degrees to the right.`)
    choose({ ...finish, turns })
  }

  return (
    <>
      <button type="button" className="leave" aria-label="Back" onClick={onDone}><Icon name="back" /></button>
      <button type="button" className="leave remove" aria-label="Delete page" onClick={() => setAsking(true)}><Icon name="trash" /></button>
      <h2 className="name">{name}</h2>
      <div className="stage">
        {url && <img className="result" src={url} alt="Your clean page" aria-busy={!ready} />}
      </div>
      <fieldset className="looks">
        <legend className="unseen">Look</legend>
        {LOOKS.map(([look, label]) => (
          <label key={look}>
            <input type="radio" name="look" checked={finish.look === look} onChange={() => choose({ ...finish, look })} />
            <span className="preview">{previews && <Preview small={previews} finish={{ look, turns: finish.turns }} />}</span>
            {label}
          </label>
        ))}
      </fieldset>
      <div className="toolbar">
        <button type="button" className="tool" onClick={rotate}><Icon name="rotate" />Rotate</button>
        <button type="button" className="tool" aria-label="Adjust corners" onClick={onAdjust}><Icon name="corners" />Corners</button>
        <button type="button" className="tool" onClick={onRetake}><Icon name="camera" />Retake</button>
        {/* Waits until the picture matches the choices, so the wrong one is never saved. */}
        <button type="button" className="button" aria-disabled={!ready} onClick={() => ready && setSaving(true)}>
          <Icon name="share" />Save or share
        </button>
      </div>
      {saving && <SaveSheet documentId={page.documentId} pageId={page.id} onClose={() => setSaving(false)} />}
      {asking && (
        <Ask title={only ? 'Delete this scan?' : 'Delete this page?'} yes={only ? 'Delete scan' : 'Delete page'} no="Keep it" danger onClose={() => setAsking(false)} onYes={onDelete}>
          <p>{only ? 'This is its only page. ' : ''}It will be removed from this device. This cannot be undone.</p>
        </Ask>
      )}
    </>
  )
}
