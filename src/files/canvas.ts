async function save(canvas: OffscreenCanvas, problem: string, options: ImageEncodeOptions): Promise<Blob> {
  try {
    return await canvas.convertToBlob(options)
  } catch {
    throw new Error(problem)
  } finally {
    canvas.width = canvas.height = 0
  }
}

/**
 * Saves a drawing as a JPEG and empties the canvas: Safari holds on to its memory otherwise.
 * Ordinary canvases are not used for this, because Chrome may put off saving those for a second.
 */
export function toJpeg(canvas: OffscreenCanvas, problem: string, quality = 0.92): Promise<Blob> {
  return save(canvas, problem, { type: 'image/jpeg', quality })
}

/** The same as a PNG, which keeps every pixel but takes much more room. */
export function toPng(canvas: OffscreenCanvas, problem: string): Promise<Blob> {
  return save(canvas, problem, { type: 'image/png' })
}

const THUMB_EDGE = 320

/** Draws a picture, made smaller if one of its sides is longer than `edge`. */
export async function drawWithin(picture: Blob, edge: number): Promise<OffscreenCanvas> {
  const bitmap = await createImageBitmap(picture)
  try {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    )
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Could not open a drawing surface')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bitmap.close()
  }
}

/** A small copy for lists. */
export async function makeThumb(picture: Blob, edge = THUMB_EDGE, quality?: number): Promise<Blob> {
  return toJpeg(await drawWithin(picture, edge), 'Could not prepare this page', quality)
}
