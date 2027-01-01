import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { toJpeg, toPng } from '../files/canvas'

GlobalWorkerOptions.workerSrc = workerUrl

const MOST_BYTES = 250_000_000
const MOST_PIXELS = 16_000_000 // iPhones refuse larger drawings.
const LONGEST_EDGE = 8192

/** How many times larger than 72 dots per inch a page is drawn. Huge pages get less than asked for. */
export function fitScale(width: number, height: number, dpi: number): { scale: number; reduced: boolean } {
  const wanted = dpi / 72
  const scale = Math.min(wanted, LONGEST_EDGE / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)))
  return { scale, reduced: scale < wanted }
}

/** What to tell the user when a PDF cannot be opened. */
export function explainPdf(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'PasswordException') return 'This PDF is locked with a password. Save a copy without the password, then choose that one.'
  if (name === 'InvalidPDFException') return 'This file could not be opened as a PDF. It may be damaged.'
  return `This PDF could not be opened. ${error instanceof Error ? error.message : String(error)}`
}

export interface DrawOptions {
  type: 'jpg' | 'png'
  dpi: number
  signal: AbortSignal
}

export interface OpenedPdf {
  pages: number
  /** Draws one page, counted from 1. */
  draw(page: number, options: DrawOptions): Promise<{ picture: Blob; reduced: boolean }>
  close(): void
}

export async function openPdf(file: File): Promise<OpenedPdf> {
  if (file.size > MOST_BYTES) throw new Error('This PDF is too big. Choose one under 250 MB.')
  const vendor = new URL(`${import.meta.env.BASE_URL}vendor/pdfjs/`, location.origin).href
  const loading = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${vendor}cmaps/`,
    standardFontDataUrl: `${vendor}standard_fonts/`,
    iccUrl: `${vendor}iccs/`,
    wasmUrl: `${vendor}wasm/`,
  })
  let pdf: PDFDocumentProxy
  try {
    pdf = await loading.promise
  } catch (error) {
    void loading.destroy()
    throw new Error(explainPdf(error))
  }
  return {
    pages: pdf.numPages,
    draw: (page, options) => draw(pdf, page, options),
    close: () => void loading.destroy(),
  }
}

async function draw(pdf: PDFDocumentProxy, number: number, { type, dpi, signal }: DrawOptions) {
  signal.throwIfAborted()
  const page = await pdf.getPage(number)
  const canvas = new OffscreenCanvas(1, 1)
  try {
    const { width, height } = page.getViewport({ scale: 1 })
    const { scale, reduced } = fitScale(width, height, dpi)
    const viewport = page.getViewport({ scale })
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Could not open a drawing surface')
    const task = page.render({
      canvas: null,
      // It can do all that is asked of it here, but TypeScript keeps the two kinds apart.
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport,
      intent: 'print', // The other kind stops while the app is in the background.
    })
    const cancel = () => task.cancel()
    signal.addEventListener('abort', cancel)
    try {
      await task.promise
    } finally {
      signal.removeEventListener('abort', cancel)
    }
    signal.throwIfAborted()
    const problem = `Page ${number} could not be saved as a picture.`
    return { picture: await (type === 'png' ? toPng(canvas, problem) : toJpeg(canvas, problem)), reduced }
  } finally {
    canvas.width = canvas.height = 0 // Safari holds on to canvas memory otherwise.
    page.cleanup()
  }
}
