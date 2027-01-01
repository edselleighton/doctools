import { useEffect, useRef, useState } from 'react'
import { explain } from '../../explain'
import { describeSize } from '../../files/names'
import { makeFiles, sameSource, type Choice, type ExportPage, type ExportSource, type MadeFiles } from '../export/files'
import { makePng, makeSmaller } from '../imaging/finish'
import { canShare, shareFiles } from '../../platform/share'
import { readFinished } from '../../store/documents'
import { Icon } from './Icon'
import { useObjectUrl } from '../../useObjectUrl'

interface Props {
  documentId: string
  /** Leaves out every other page. */
  pageId?: string
  /** Settles when changes that are still being saved are done. */
  saved?: Promise<unknown> | undefined
  /** Goes up when pages were cleaned up in the background. */
  version?: number
  onClose(): void
}

/** The last choices, for as long as the app is open. */
let last: Choice = { format: 'pdf', paper: 'a4', size: 'sharp' }

interface OptionsProps<T extends string> {
  title: string
  value: T
  options: [T, string][]
  onChange(value: T): void
}

function Options<T extends string>({ title, value, options, onChange }: OptionsProps<T>) {
  return (
    <fieldset className="options">
      <legend>{title}</legend>
      {options.map(([option, label]) => (
        <label key={option}>
          <input type="radio" name={title} checked={value === option} onChange={() => onChange(option)} />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

function SaveLink({ file }: { file: File }) {
  return <a className="button" role="link" href={useObjectUrl(file)} download={file.name}><Icon name="save" />Save</a>
}

/**
 * Saves a scan as a file or hands it to another app. The files are made as soon as the choices
 * change: browsers only share right after a tap, which leaves no time to make them then.
 */
export function SaveSheet({ documentId, pageId, saved, version = 0, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [source, setSource] = useState<ExportSource>()
  const [choice, setChoice] = useState(last)
  const [made, setMade] = useState<MadeFiles>()
  const [place, setPlace] = useState(0)
  const [problem, setProblem] = useState('')
  const [sharing, setSharing] = useState(false)

  useEffect(() => {
    if (!dialog.current!.open) dialog.current!.showModal()
  }, [])

  useEffect(() => {
    let current = true
    async function read() {
      await saved
      const found = await readFinished(documentId, pageId)
      // Pages of other scans may have been cleaned up: that must not take the ready files away.
      if (current) setSource((now) => (sameSource(now, found) ? now : found))
    }
    read().catch((error: unknown) => current && setProblem(explain(error)))
    return () => {
      current = false
    }
  }, [version])

  // Smaller copies are kept while this is open, so that another paper size takes no time.
  const smaller = useRef(new Map<string, Promise<Blob>>())
  function shrink({ key, picture }: ExportPage) {
    const known = smaller.current.get(key) ?? makeSmaller(picture)
    smaller.current.set(key, known)
    return known
  }

  useEffect(() => {
    if (!source || source.pages.length === 0) return
    let current = true
    setMade(undefined)
    setProblem('')
    makeFiles(source, choice, { shrink, toPng: ({ picture }, size) => makePng(picture, size), onPage: setPlace, wanted: () => current }).then(
      (files) => current && setMade(files),
      (error: unknown) => {
        smaller.current.clear() // So that another attempt starts over.
        if (current) setProblem(explain(error))
      },
    )
    return () => {
      current = false
    }
  }, [source, choice])

  function choose(changes: Partial<Choice>) {
    last = { ...choice, ...changes }
    setChoice(last)
  }

  async function share(files: File[]) {
    if (sharing) return
    setSharing(true)
    setProblem('')
    try {
      await shareFiles(files)
    } catch (error) {
      setProblem(explain(error))
    } finally {
      setSharing(false)
    }
  }

  const pages = source?.pages.length ?? 0
  const missing = source && source.only === undefined ? source.total - pages : 0
  const shareable = made && canShare(made.share)

  function advice(): string {
    if (shareable === 'too-many') return ' That is too many pictures to share at once. Save the zip, or share a PDF.'
    // Some browsers share pictures and PDFs only.
    if (shareable === 'no' && choice.format === 'docx' && 'share' in navigator) return ' This browser cannot share Word files. Save it, then share it from your files.'
    return ''
  }

  function state(): string {
    if (problem) return problem
    if (!source) return 'Preparing…'
    if (pages === 0) return 'No page is ready yet.'
    if (!made) return pages > 1 && place > 0 ? `Preparing page ${place} of ${pages}…` : 'Preparing…'
    const kind = { pdf: 'PDF', jpg: 'JPG', png: 'PNG', docx: 'Word' }[choice.format]
    const zipped = made.save.name.endsWith('.zip')
    const many = zipped ? `ZIP with ${pages} ${kind}s` : pages > 1 ? `${kind}, ${pages} pages` : kind
    return `${many}, ${describeSize(made.save.size)}.${advice()}`
  }

  return (
    <dialog ref={dialog} className="ask save" aria-labelledby="save" onClose={onClose}>
      <h2 id="save">{source?.only !== undefined && source.total > 1 ? `Save or share page ${source.only}` : 'Save or share'}</h2>
      <Options title="File type" value={choice.format} options={[['pdf', 'PDF'], ['jpg', 'JPG'], ['png', 'PNG'], ['docx', 'Word']]} onChange={(format) => choose({ format })} />
      {(choice.format === 'pdf' || choice.format === 'docx') && (
        <Options title="Paper size" value={choice.paper} options={[['a4', 'A4'], ['letter', 'Letter'], ['fit', 'Fit to page']]} onChange={(paper) => choose({ paper })} />
      )}
      <Options title="Quality" value={choice.size} options={[['sharp', 'Sharper'], ['small', 'Smaller file']]} onChange={(size) => choose({ size })} />
      {missing > 0 && <p className="note">{missing === 1 ? '1 page is' : `${missing} pages are`} not ready yet and will be left out.</p>}
      <p className="state" aria-live="polite">{state()}</p>
      <div className="actions">
        <button type="button" className="secondary" onClick={() => dialog.current!.close()}>Close</button>
        {made && shareable === 'yes' && (
          <button type="button" className="secondary" aria-disabled={sharing} onClick={() => void share(made.share)}><Icon name="share" />Share</button>
        )}
        {made ? <SaveLink file={made.save} /> : <a className="button" role="link" aria-disabled="true"><Icon name="save" />Save</a>}
      </div>
    </dialog>
  )
}
