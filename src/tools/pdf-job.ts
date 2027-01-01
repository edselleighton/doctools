import { explain } from '../explain'
import { fileName } from '../files/names'
import { makeZip } from '../files/zip'
import { createStore } from '../kept'
import { working } from '../news'
import { deviceKind } from '../platform/install'
import { recall } from '../platform/remember'
import { writeRanges } from './page-ranges'
import { openPdf, type OpenedPdf } from './pdf-engine'
import type { Made } from './SaveResult'

export interface PictureOptions {
  type: 'jpg' | 'png'
  dpi: number
}

type Job = {
  /** The open PDF. */
  file?: { name: string; pages: number } | undefined
  problem?: string | undefined
} & (
  | { step: 'choosing' | 'opening' }
  /** `done` of `total` pages are drawn. */
  | { step: 'drawing'; done: number; total: number }
  /** `pages` are ready to save, and `rest` has to wait until they are saved. */
  | { step: 'made'; made: Made; pages: number[]; rest: number[]; reduced: number }
)

/** Kept here rather than on the screen, so that it goes on when the user opens another tool. */
export const pdfJob = createStore<Job>({ step: 'choosing' })

let pdf: OpenedPdf | undefined
let running: AbortController | undefined

/** How much is made before it has to be saved. All of it is in memory until then. */
// The tests store a smaller size.
const partBytes = () => Number(recall('part-bytes')) || (deviceKind() === 'computer' ? 1_000_000_000 : 250_000_000)

const now = () => ({ file: pdfJob.get().file })

/** Keeps the screen on, since locking a phone stops the work. Browsers may refuse. */
function stayAwake(): () => void {
  let done = false
  let lock: WakeLockSentinel | undefined
  const ask = async () => {
    if (document.visibilityState !== 'visible') return
    const given = await navigator.wakeLock?.request('screen').catch(() => undefined)
    if (done) void given?.release().catch(() => {})
    else lock = given
  }
  void ask()
  document.addEventListener('visibilitychange', ask) // Browsers take it back when the app is left.
  return () => {
    done = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release().catch(() => {})
  }
}

/** Runs one thing at a time. Starting another, or `cancelPdf`, ends it. */
async function run(work: (signal: AbortSignal) => Promise<void>) {
  running?.abort()
  const mine = (running = new AbortController())
  working.set((count) => count + 1)
  const sleep = stayAwake()
  try {
    await work(mine.signal)
  } catch (error) {
    if (running === mine) pdfJob.set({ ...now(), step: 'choosing', problem: mine.signal.aborted ? undefined : explain(error) })
  } finally {
    sleep()
    working.set((count) => count - 1)
    if (running === mine) running = undefined
  }
}

export function choosePdf(file: File): Promise<void> {
  return run(async (signal) => {
    pdfJob.set({ step: 'opening' })
    pdf?.close()
    pdf = undefined
    const opened = await openPdf(file)
    if (signal.aborted) return opened.close()
    pdf = opened
    pdfJob.set({ step: 'choosing', file: { name: file.name, pages: opened.pages } })
  })
}

/** Makes pictures of these pages, or of as many as fit in one part. */
export function makePictures(pages: number[], { type, dpi }: PictureOptions): Promise<void> {
  return run(async (signal) => {
    const { file } = now()
    if (!pdf || !file) return
    const most = partBytes()
    const files: File[] = []
    let bytes = 0
    let reduced = 0
    const base = file.name.replace(/\.pdf$/i, '')
    pdfJob.set({ file, step: 'drawing', done: 0, total: pages.length })
    for (const page of pages) {
      const drawn = await pdf.draw(page, { type, dpi, signal })
      signal.throwIfAborted()
      const mime = type === 'png' ? 'image/png' : 'image/jpeg'
      files.push(new File([drawn.picture], `${fileName(base, page, file.pages)}.${type}`, { type: mime }))
      bytes += drawn.picture.size
      if (drawn.reduced) reduced += 1
      pdfJob.set({ file, step: 'drawing', done: files.length, total: pages.length })
      if (bytes >= most) break
    }
    const ready = pages.slice(0, files.length)
    const rest = pages.slice(files.length)
    let save = files[0]!
    if (files.length > 1) {
      // Parts need names of their own.
      const part = ready.length === file.pages || (rest.length === 0 && ready[0] === 1) ? '' : ` - pages ${writeRanges(ready)}`
      const zip = await makeZip(files.map((content) => ({ name: content.name, content })))
      signal.throwIfAborted()
      save = new File([zip], `${fileName(base + (part.length > 40 ? ' - some pages' : part))}.zip`, { type: 'application/zip' })
    }
    pdfJob.set({ file, step: 'made', made: { save, single: files }, pages: ready, rest, reduced })
  })
}

/** Stops the work. The PDF stays open. */
export function cancelPdf() {
  running?.abort()
}

/** Drops what was made, because other choices were made since. */
export function dropPictures() {
  if (pdfJob.get().step === 'made' || pdfJob.get().problem) pdfJob.set({ ...now(), step: 'choosing' })
}
