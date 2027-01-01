import { useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { useKept, useStore } from '../kept'
import { describeSize } from '../files/names'
import { readRanges, writeRanges } from './page-ranges'
import { Choice, DropBox, Picker, useDrop } from './parts'
import { cancelPdf, choosePdf, dropPictures, makePictures, pdfJob } from './pdf-job'
import { SaveResult } from './SaveResult'

/** With more pages than this, tick boxes would be a wall of numbers. */
const MOST_BOXES = 24
const DPI = { normal: 150, sharp: 300 }

const pictures = (count: number) => (count === 1 ? '1 picture' : `${count} pictures`)

export default function PdfToImages() {
  const job = useStore(pdfJob)
  const [which, setWhich] = useKept<'all' | 'some'>('pdf-which', 'all')
  const [text, setText] = useKept('pdf-pages', '')
  const [type, setType] = useKept<'jpg' | 'png'>('pdf-type', 'jpg')
  const [quality, setQuality] = useKept<keyof typeof DPI>('pdf-quality', 'normal')
  const [taken, setTaken] = useState(false)
  const [asked, setAsked] = useState(false)
  const [wrong, setWrong] = useState('')

  function open(files: File[]) {
    if (pdfJob.get().step === 'drawing') return // Cancel comes first.
    const file = files.find(({ type, name }) => type === 'application/pdf' || /\.pdf$/i.test(name))
    setWrong(file ? '' : 'That is not a PDF. Choose a file that ends in .pdf.')
    if (!file) return
    setWhich('all')
    setText('')
    setAsked(false)
    void choosePdf(file)
  }
  const over = useDrop(open)
  const picker = (name: ReactNode) => <Picker label="PDF to open" accept="application/pdf,.pdf" onFiles={open}>{name}</Picker>

  /** Changes a choice, after which what was made no longer fits. */
  function change<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value)
      setAsked(false)
      dropPictures()
    }
  }

  const { file } = job
  if (!file) {
    return (
      <>
        <DropBox over={over} icon="text" hint="Drop a PDF here">{picker(<><Icon name="add" /> Choose PDF</>)}</DropBox>
        <p className="note" role="status">{job.step === 'opening' ? 'Opening the PDF…' : wrong || job.problem}</p>
      </>
    )
  }

  const found = which === 'all' ? { pages: Array.from({ length: file.pages }, (_, i) => i + 1) } : readRanges(text, file.pages)
  const pages = 'pages' in found ? found.pages : []
  const chosen = new Set(pages)
  const options = { type, dpi: DPI[quality] }

  function toggle(page: number) {
    const next = chosen.has(page) ? pages.filter((each) => each !== page) : [...pages, page].sort((a, b) => a - b)
    change<string>(setText)(writeRanges(next))
  }

  function start(pages: number[]) {
    setTaken(false)
    if (pages.length === 0) return setAsked(true)
    void makePictures(pages, options)
  }

  // An empty field is not a mistake until something is asked of it.
  const complaint = 'problem' in found && (asked || text.trim() !== '') ? found.problem : ''

  return (
    <>
      <div className={over ? 'opened over' : 'opened'}>
        <Icon name="text" />
        <p><strong>{file.name}</strong> <span className="note">{file.pages === 1 ? '1 page' : `${file.pages} pages`}</span></p>
        {job.step !== 'drawing' && picker('Change')}
      </div>
      {wrong && <p className="note" role="alert">{wrong}</p>}

      {job.step === 'drawing' ? (
        <section className="result" aria-label="Progress">
          <p role="status">Making {pictures(job.total)}. Keep the app open until this is done.</p>
          <progress aria-label="Pages done" value={job.done} max={job.total} />
          <p className="note">{job.done} of {job.total} pages done</p>
          <button type="button" className="plain" onClick={cancelPdf}>Cancel</button>
        </section>
      ) : (
        <>
          {file.pages > 1 && (
            <div>
              <Choice label="Pages to save" options={[['all', 'All pages'], ['some', 'Choose pages']]} value={which} onChange={change<'all' | 'some'>(setWhich)} />
              {which === 'some' && (
                <div className="ranges">
                  <input
                    className="field"
                    aria-label="Pages"
                    aria-describedby="pages-found"
                    aria-invalid={complaint !== ''}
                    placeholder="Such as 1-3, 5"
                    autoComplete="off"
                    value={text}
                    onChange={({ target }) => change<string>(setText)(target.value)}
                  />
                  <p id="pages-found" className="note" role="status">{complaint || (pages.length > 0 ? `${pages.length} of ${file.pages} pages chosen` : 'Type the pages to save, such as 1-3, 5.')}</p>
                  {file.pages <= MOST_BOXES && (
                    <fieldset className="pick">
                      <legend>Or tick them</legend>
                      {Array.from({ length: file.pages }, (_, i) => i + 1).map((page) => (
                        <label key={page}>
                          <input type="checkbox" aria-label={`Page ${page}`} checked={chosen.has(page)} onChange={() => toggle(page)} />
                          <span>{page}</span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                </div>
              )}
            </div>
          )}
          <Choice label="Picture type" options={[['jpg', 'JPG'], ['png', 'PNG']]} value={type} onChange={change<'jpg' | 'png'>(setType)} />
          <Choice label="Quality" options={[['normal', 'Normal'], ['sharp', 'Sharp']]} value={quality} onChange={change<keyof typeof DPI>(setQuality)} />

          {job.step === 'made' ? (
            <SaveResult
              made={job.made}
              title={`${pictures(job.pages.length)} ready, ${describeSize(job.made.save.size)}`}
              onTaken={() => setTaken(true)}
            >
              {job.reduced > 0 && <p className="note">{job.reduced === 1 ? '1 very large page was' : `${job.reduced} very large pages were`} made a little smaller than asked, to fit in memory.</p>}
              {job.rest.length > 0 && (
                <>
                  <p>That is as much as fits at once: pages {job.pages[0]} to {job.pages.at(-1)}. Save them, then go on with the other {job.rest.length}.</p>
                  <button
                    type="button"
                    className="plain"
                    aria-disabled={!taken}
                    onClick={() => taken && start(job.rest)}
                  >
                    Make the next pictures
                  </button>
                </>
              )}
            </SaveResult>
          ) : (
            <div>
              <button type="button" className="wide" onClick={() => start(pages)}>Make {pages.length === 0 ? 'pictures' : pictures(pages.length)}</button>
              <p className="note" role="status">{job.problem}</p>
            </div>
          )}
        </>
      )}
    </>
  )
}
