import { drawWithin, makeThumb, toJpeg, toPng } from '../../files/canvas'
import type { CleanPage } from './messages'

export { makeThumb }

export type Look = 'color' | 'gray' | 'ink' | 'original'

/** How a finished page is shown and saved. `turns` counts quarter turns to the right. */
export interface Finish {
  look: Look
  turns: number
}

export const PLAIN: Finish = { look: 'color', turns: 0 }

const INK = 175 // Darker than this counts as ink. The paper is already an even white by now.

/** Removes the color from RGBA pixels, and for `ink` the shades of gray too. */
export function applyLook(pixels: Uint8ClampedArray, look: Look): void {
  if (look !== 'gray' && look !== 'ink') return
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = pixels[i]! * 0.299 + pixels[i + 1]! * 0.587 + pixels[i + 2]! * 0.114
    pixels[i] = pixels[i + 1] = pixels[i + 2] = look === 'gray' ? gray : gray < INK ? 0 : 255
  }
}

/** Draws a cleaned picture on a canvas of the right size, with a look and turned. */
function draw(canvas: HTMLCanvasElement | OffscreenCanvas, bitmap: ImageBitmap, { look, turns }: Finish) {
  const sideways = turns % 2 === 1
  canvas.width = sideways ? bitmap.height : bitmap.width
  canvas.height = sideways ? bitmap.width : bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true }) as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!context) throw new Error('Could not open a drawing surface')
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((turns * Math.PI) / 2)
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  if (look !== 'gray' && look !== 'ink') return
  // A strip at a time, so that a large page is not held in memory twice.
  for (let y = 0; y < canvas.height; y += 256) {
    const strip = context.getImageData(0, y, canvas.width, Math.min(256, canvas.height - y))
    applyLook(strip.data, look)
    context.putImageData(strip, 0, y)
  }
}

/** Makes the picture to show and save. */
export async function finishPage(page: CleanPage, finish: Finish): Promise<Blob> {
  const { look, turns } = finish
  const source = look === 'original' ? page.original : page.clean
  if (turns === 0 && (look === 'color' || look === 'original')) return source

  const bitmap = await createImageBitmap(source)
  const canvas = new OffscreenCanvas(1, 1)
  try {
    draw(canvas, bitmap, finish)
    return await toJpeg(canvas, 'Could not prepare this page')
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0 // Safari holds on to canvas memory otherwise.
  }
}

/**
 * Shows a small copy of the page in a look. `small` holds the small copies made by `makePreviews`.
 * Nothing is drawn if `wanted` says that other choices were made meanwhile.
 */
export async function drawPreview(canvas: HTMLCanvasElement, small: CleanPage, finish: Finish, wanted: () => boolean): Promise<void> {
  const bitmap = await createImageBitmap(finish.look === 'original' ? small.original : small.clean)
  if (wanted()) draw(canvas, bitmap, finish)
  bitmap.close()
}

const PREVIEW_EDGE = 160
const SMALLER_EDGE = 2000

/** A copy that takes less room and is still easy to read, or the picture itself if that is no larger. */
export async function makeSmaller(picture: Blob): Promise<Blob> {
  const copy = await makeThumb(picture, SMALLER_EDGE, 0.75)
  return copy.size < picture.size ? copy : picture
}

/** A copy as a PNG, at full size or no larger than other smaller copies. */
export async function makePng(picture: Blob, size: 'sharp' | 'small'): Promise<Blob> {
  return toPng(await drawWithin(picture, size === 'small' ? SMALLER_EDGE : Infinity), 'Could not prepare this page')
}

/** Every picture that is kept of a page. */
export async function makePictures(page: CleanPage, finish: Finish) {
  const finished = await finishPage(page, finish)
  return { finished, thumb: await makeThumb(finished), previews: await makePreviews(page) }
}

/** Small copies kept with a page, so that its looks can be shown without cleaning it up again. */
export async function makePreviews(page: CleanPage): Promise<CleanPage> {
  const clean = await makeThumb(page.clean, PREVIEW_EDGE)
  return { clean, original: await makeThumb(page.original, PREVIEW_EDGE) }
}
