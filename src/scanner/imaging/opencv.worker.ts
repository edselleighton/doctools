import { fitSize, type Corners } from '../../files/geometry'
import type { CleanPage, JobReply, JobRequest } from './messages'
import { cleanPage, findPage, flattenPage, withMats, type Cv, type Mat } from './page'

type Loader = { default: (wasm: ArrayBuffer) => Promise<{ cv: Cv }> }

async function load(): Promise<{ cv: Cv }> {
  // A full address: the dev server refuses to import a bare /vendor path.
  const base = new URL(`${import.meta.env.BASE_URL}vendor/`, self.location.origin).href
  const url = `${base}opencv.js`
  const [loader, response] = await Promise.all([
    import(/* @vite-ignore */ url) as Promise<Loader>,
    fetch(`${base}opencv.wasm`),
  ])
  if (!response.ok) throw new Error(`Could not load the image tools (${response.status})`)
  return loader.default(await response.arrayBuffer())
}

async function readPixels(photo: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(photo)
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height)
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Could not open a drawing surface')
    context.drawImage(bitmap, 0, 0, width, height)
    return context.getImageData(0, 0, width, height)
  } finally {
    bitmap.close()
  }
}

const scale = (corners: Corners, x: number, y: number) =>
  corners.map((corner) => ({ x: corner.x * x, y: corner.y * y })) as Corners

function find(cv: Cv, picture: ImageData): Corners | undefined {
  return withMats((keep) => {
    const corners = findPage(cv, keep(cv.matFromImageData(picture)))
    return corners && scale(corners, 1 / picture.width, 1 / picture.height)
  })
}

function draw(picture: Mat): OffscreenCanvas {
  const canvas = new OffscreenCanvas(picture.cols, picture.rows)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not open a drawing surface')
  context.putImageData(new ImageData(new Uint8ClampedArray(picture.data), picture.cols, picture.rows), 0, 0)
  return canvas
}

async function clean(cv: Cv, photo: Blob, corners: Corners): Promise<CleanPage> {
  const pixels = await readPixels(photo)
  const canvases = withMats((keep) => {
    const source = keep(cv.matFromImageData(pixels))
    const page = keep(flattenPage(cv, source, scale(corners, pixels.width, pixels.height)))
    return { clean: draw(keep(cleanPage(cv, page))), original: draw(page) }
  })
  const jpeg = { type: 'image/jpeg', quality: 0.92 }
  return { clean: await canvases.clean.convertToBlob(jpeg), original: await canvases.original.convertToBlob(jpeg) }
}

function run(cv: Cv, job: JobRequest): unknown {
  switch (job.type) {
    case 'find':
      return find(cv, job.frame)
    case 'locate':
      return readPixels(job.photo).then((pixels) => find(cv, pixels))
    case 'clean':
      return clean(cv, job.photo, job.corners)
  }
}

let loading: ReturnType<typeof load> | undefined

self.onmessage = async ({ data: job }: MessageEvent<JobRequest>) => {
  let reply: JobReply
  try {
    const { cv } = await (loading ??= load())
    reply = { id: job.id, result: await run(cv, job) }
  } catch (error) {
    // OpenCV throws bare numbers (memory addresses), which mean nothing to the user.
    reply = { id: job.id, error: error instanceof Error ? error.message : 'This photo could not be cleaned up' }
  }
  self.postMessage(reply)
}
