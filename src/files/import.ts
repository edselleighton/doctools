import { toJpeg } from './canvas'
import { fitSize } from './geometry'

const MAX_BYTES = 40_000_000
const MAX_PIXELS = 110_000_000 // Opening a photo takes 4 bytes per pixel, which phones run out of.

/** Whether this is the kind of photo that iPhones take, which most other devices cannot open. */
export async function isHeic(file: Blob): Promise<boolean> {
  const start = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer())
  return /^ftyp(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(start)
}

/**
 * Prepares an uploaded picture: turns it upright, shrinks it if it is very large, and
 * saves it as a plain JPEG. This also drops hidden details such as the photo's location.
 */
export async function importPhoto(file: Blob): Promise<Blob> {
  if (file.size > MAX_BYTES) throw new Error('This file is too big. Choose a photo under 40 MB.')
  const url = URL.createObjectURL(file)
  const image = new Image()
  const canvas = new OffscreenCanvas(1, 1)
  try {
    const unreadable = new Error((await isHeic(file)) ? 'This device cannot open HEIC photos. Save it as a JPG first.' : 'This file could not be opened as a photo. Try a JPG or PNG.')
    await new Promise((resolve, reject) => {
      image.onload = resolve
      image.onerror = () => reject(unreadable)
      image.src = url
    })
    // The size is known before the picture is unpacked, so a huge one is turned away in time.
    if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) {
      throw new Error('This photo has too many pixels. Choose one under 110 megapixels.')
    }
    await image.decode().catch(() => Promise.reject(unreadable))
    Object.assign(canvas, fitSize(image.naturalWidth, image.naturalHeight))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not open a drawing surface')
    context.fillStyle = '#fff' // Shows behind see-through pictures.
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await toJpeg(canvas, 'Could not prepare this photo')
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0 // Safari holds on to canvas memory otherwise.
  }
}
