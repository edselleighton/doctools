import { fileName } from '../../files/names'
import { makePdf, type Paper } from '../../files/pdf'
import { makeWord, WORD_TYPE } from './word'
import { makeZip } from '../../files/zip'

export interface Choice {
  format: 'pdf' | 'jpg' | 'png' | 'docx'
  paper: Paper
  size: 'sharp' | 'small'
}

export interface ExportPage {
  /** Changes whenever the picture does. Storage hands out a new copy of the same picture each time. */
  key: string
  /** Its place in the scan, counted from 1. */
  number: number
  picture: Blob
}

/** What there is to save of a scan, or of one of its pages. */
export interface ExportSource {
  name: string
  /** How many pages the scan has. */
  total: number
  /** The page this is about, if it is not about the whole scan. */
  only?: number | undefined
  pages: ExportPage[]
}

/** Whether the same files would come out of both. */
export function sameSource(a: ExportSource | undefined, b: ExportSource): boolean {
  const about = ({ name, total, only, pages }: ExportSource) => JSON.stringify([name, total, only, pages.map(({ key, number }) => [key, number])])
  return a !== undefined && about(a) === about(b)
}

export interface MadeFiles {
  /** One file with everything. */
  save: File
  /** The same for other apps, which rarely open zip files. */
  share: File[]
}

interface Tools {
  /** Makes a smaller copy of a page's picture. */
  shrink(page: ExportPage): Promise<Blob>
  /** Makes a PNG of a page's picture. */
  toPng(page: ExportPage, size: Choice['size']): Promise<Blob>
  /** Called before each page. */
  onPage(place: number): void
  /** Whether the files are still wanted. */
  wanted(): boolean
}

/** Makes the files for a choice, or nothing if they are not wanted any more. */
export async function makeFiles({ name, total, only, pages }: ExportSource, choice: Choice, { shrink, toPng, onPage, wanted }: Tools): Promise<MadeFiles | undefined> {
  const pictures: Blob[] = []
  for (const [i, page] of pages.entries()) {
    onPage(i + 1)
    if (choice.format === 'png') pictures.push(await toPng(page, choice.size))
    else pictures.push(choice.size === 'small' ? await shrink(page) : page.picture)
    if (!wanted()) return undefined
  }
  const base = only === undefined ? fileName(name) : fileName(name, only, total)
  if (choice.format === 'pdf') {
    const pdf = new File([await makePdf(pictures, choice.paper, base)], `${base}.pdf`, { type: 'application/pdf' })
    return { save: pdf, share: [pdf] }
  }
  if (choice.format === 'docx') {
    const word = new File([await makeWord(pictures, choice.paper)], `${base}.docx`, { type: WORD_TYPE })
    return { save: word, share: [word] }
  }
  const { format } = choice
  const type = format === 'png' ? 'image/png' : 'image/jpeg'
  const photos = pictures.map((picture, i) => new File([picture], `${fileName(name, pages[i]!.number, total)}.${format}`, { type }))
  if (photos.length === 1) return { save: photos[0]!, share: photos }
  return { save: new File([await makeZip(photos.map((photo) => ({ name: photo.name, content: photo })))], `${base}.zip`, { type: 'application/zip' }), share: photos }
}
