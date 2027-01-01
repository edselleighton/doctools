import { explain } from '../explain'
import { makeThumb } from '../files/canvas'
import { importPhoto } from '../files/import'
import { makePdf, type Paper } from '../files/pdf'
import { createStore } from '../kept'
import { working } from '../news'
import type { Made } from './SaveResult'

export interface Photo {
  id: string
  name: string
  picture: Blob
  thumb: Blob
}

interface List {
  photos: Photo[]
  /** The photo being opened, of all that were just added. */
  opening?: { place: number; total: number } | undefined
  /** Files that could not be used, and why. */
  skipped: string[]
  made?: Made | undefined
  problem?: string | undefined
}

/** Kept here rather than on the screen, so that it is still there after opening another tool. */
export const photoList = createStore<List>({ photos: [], skipped: [] })

/** Changes the photos, after which a PDF made before no longer fits. */
const change = (photos: Photo[]) => photoList.set((now) => ({ ...now, photos, made: undefined, problem: undefined }))

const THUMB_EDGE = 160

let adding = Promise.resolve()
/** Goes up when the list is cleared, so that photos still on their way are left out. */
let round = 0

/** Opens the files one at a time, which is all that a phone's memory allows. */
export function addPhotos(files: File[]): Promise<void> {
  const mine = round
  adding = adding.then(async () => {
    if (mine !== round) return
    photoList.set((now) => ({ ...now, skipped: [] }))
    working.set((count) => count + 1)
    for (const [i, file] of files.entries()) {
      photoList.set((now) => ({ ...now, opening: { place: i + 1, total: files.length } }))
      try {
        const picture = await importPhoto(file)
        const photo = { id: crypto.randomUUID(), name: file.name || 'Photo', picture, thumb: await makeThumb(picture, THUMB_EDGE) }
        if (mine !== round) break
        change([...photoList.get().photos, photo])
      } catch (error) {
        if (mine !== round) break
        photoList.set((now) => ({ ...now, skipped: [...now.skipped, `${file.name || 'A photo'}: ${explain(error)}`] }))
      }
    }
    photoList.set((now) => ({ ...now, opening: undefined }))
    working.set((count) => count - 1)
  })
  return adding
}

/** Puts the photo at one place at another. */
export function movePhoto(from: number, to: number) {
  const photos = [...photoList.get().photos]
  photos.splice(to, 0, ...photos.splice(from, 1))
  change(photos)
}

export function removePhoto(id: string) {
  change(photoList.get().photos.filter((photo) => photo.id !== id))
}

export function clearPhotos() {
  round += 1
  photoList.set({ photos: [], skipped: [] })
}

/** For when another paper size is chosen. The list is copied, so that a PDF still being made does not fit either. */
export function dropPdf() {
  change([...photoList.get().photos])
}

export async function makePhotoPdf(paper: Paper): Promise<void> {
  const { photos } = photoList.get()
  const day = new Date()
  const two = (part: number) => String(part).padStart(2, '0')
  const name = `Photos ${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`
  working.set((count) => count + 1)
  try {
    const pdf = await makePdf(photos.map(({ picture }) => picture), paper, name)
    const file = new File([pdf], `${name}.pdf`, { type: 'application/pdf' })
    // Dropped if the photos were changed meanwhile.
    photoList.set((now) => (now.photos === photos ? { ...now, made: { save: file, single: [file] }, problem: undefined } : now))
  } catch (error) {
    photoList.set((now) => (now.photos === photos ? { ...now, problem: explain(error) } : now))
  } finally {
    working.set((count) => count - 1)
  }
}
