import { useRef, useState } from 'react'
import { explain } from '../../explain'
import { deleteDocument, deletePage, movePage, openDocument, renameDocument } from '../../store/documents'
import { Ask } from './Ask'
import { Dock } from './Dock'
import { Icon } from './Icon'
import { SaveSheet } from './SaveSheet'
import { Sheet } from './Sheet'
import { useStored } from './useStored'

interface Props {
  documentId: string
  /** Settles when changes that are still being saved are done. */
  saved: Promise<unknown> | undefined
  /** Goes up when pages were cleaned up in the background. */
  version: number
  onCamera(): void
  onFiles(files: File[]): void
  /** `finished` is false for a page whose corners still have to be confirmed. */
  onOpen(pageId: string, finished: boolean): void
  /** Called for a page that is still being cleaned up. */
  onWaiting(): void
  onMessage(message: string): void
  onBack(message?: string): void
  /** Called when nothing of the document is left. */
  onDeleted(): void
}

type Question = { about: 'name' } | { about: 'document' } | { about: 'page'; pageId: string; number: number }

/** All pages of a scan, where they are put in order and the scan is named or deleted. */
export function DocumentScreen({ documentId, saved, version, onCamera, onFiles, onOpen, onWaiting, onMessage, onBack, onDeleted }: Props) {
  const [stored, reload] = useStored(() => openDocument(documentId), saved, version, (error) => onBack(explain(error)))
  const [editing, setEditing] = useState(false)
  const [question, setQuestion] = useState<Question>()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  /** The place of a page that was just deleted, where keyboard users carry on. */
  const vacated = useRef<number>(undefined)
  if (!stored) return null
  const { pages } = stored
  const waiting = pages.filter((page) => page.waiting).length
  const count = pages.length === 1 ? '1 page' : `${pages.length} pages`

  /** Makes a change, shows the result, and says what happened. */
  async function change<T>(work: Promise<T>, done: (result: T) => string) {
    try {
      const result = await work
      await reload()
      onMessage(done(result))
    } catch (error) {
      onMessage(explain(error))
    }
  }

  async function removeAll() {
    try {
      await deleteDocument(documentId)
      onDeleted()
    } catch (error) {
      onMessage(explain(error))
    }
  }

  function move(pageId: string, from: number, step: -1 | 1) {
    const to = from + step
    if (to < 0 || to >= pages.length) return
    void change(movePage(documentId, pageId, step), ({ place, count }) => `Page ${from + 1} is now page ${place} of ${count}.`)
  }

  function askToRemove(pageId: string, number: number) {
    setQuestion(pages.length === 1 ? { about: 'document' } : { about: 'page', pageId, number })
  }

  async function removeOne(pageId: string, number: number) {
    vacated.current = number - 1
    await change(deletePage(pageId), (left) => `Page ${number} deleted, ${left} left.`)
  }

  function close() {
    setQuestion(undefined)
    if (vacated.current === undefined) return
    const tiles = list.current!.querySelectorAll<HTMLElement>('li > button')
    tiles[Math.min(vacated.current, tiles.length - 1)]?.focus()
    vacated.current = undefined
  }

  return (
    <>
      <div className="title">
        <button type="button" className="plain" aria-label="Back" onClick={() => onBack()}><Icon name="back" /></button>
        <h2>{stored.name}</h2>
        <button
          type="button"
          className="plain"
          aria-label="Rename"
          onClick={() => {
            setName(stored.name)
            setQuestion({ about: 'name' })
          }}
        >
          <Icon name="rename" />
        </button>
        <button type="button" className="plain" aria-label="Delete scan" onClick={() => setQuestion({ about: 'document' })}><Icon name="trash" /></button>
      </div>
      <div className="count">
        <span className="note">{count}{waiting > 0 && `, cleaning up ${waiting}…`}</span>
        <button type="button" className="plain" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit pages'}</button>
      </div>
      <ul className="sheets" ref={list}>
        {pages.map(({ id, thumb, unsure, waiting }, i) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => (waiting ? onWaiting() : onOpen(id, thumb !== undefined))}
            >
              <Sheet thumb={thumb} />
              <strong>Page {i + 1}</strong>
              {waiting ? <small>Cleaning up…</small> : !thumb && <small>Not finished</small>}
              {unsure && <small className="unsure">Check edges</small>}
            </button>
            {editing && (
              <div className="edit">
                {/* Not really disabled at the ends, which would lose the place of keyboard users. */}
                <button type="button" className="plain" aria-label={`Move page ${i + 1} earlier`} aria-disabled={i === 0} onClick={() => move(id, i, -1)}><Icon name="back" /></button>
                <button type="button" className="plain" aria-label={`Move page ${i + 1} later`} aria-disabled={i === pages.length - 1} onClick={() => move(id, i, 1)}><Icon name="forward" /></button>
                <button type="button" className="plain" aria-label={`Delete page ${i + 1}`} onClick={() => askToRemove(id, i + 1)}><Icon name="trash" /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Dock onCamera={onCamera} onFiles={onFiles} onSave={() => setSaving(true)} />
      {saving && <SaveSheet documentId={documentId} saved={saved} version={version} onClose={() => setSaving(false)} />}

      {question?.about === 'name' && (
        <Ask title="Rename scan" yes="Save name" no="Cancel" onClose={close} onYes={() => change(renameDocument(documentId, name), () => 'Name saved.')}>
          <input className="field" aria-label="Name" value={name} maxLength={100} required pattern=".*\S.*" title="Type a name" autoFocus onFocus={({ target }) => target.select()} onChange={({ target }) => setName(target.value)} />
        </Ask>
      )}
      {question?.about === 'document' && (
        <Ask title="Delete this scan?" yes="Delete scan" no="Keep it" danger onClose={close} onYes={removeAll}>
          <p>“{stored.name}” ({count}) will be removed from this device. This cannot be undone.</p>
        </Ask>
      )}
      {question?.about === 'page' && (
        <Ask title={`Delete page ${question.number}?`} yes="Delete page" no="Keep it" danger onClose={close} onYes={() => removeOne(question.pageId, question.number)}>
          <p>It will be removed from this device. This cannot be undone.</p>
        </Ask>
      )}
    </>
  )
}
