import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page } from '@playwright/test'
import { downloadName } from './files'

export const samplePath = fileURLToPath(new URL('../fixtures/page.jpg', import.meta.url))
export const sample = readFileSync(samplePath)

/** Where the page's corners are in the sample photo, as fractions of its size. */
export const sampleCorners = [[252, 230], [1052, 219], [1023, 1443], [120, 1373]].map(
  ([x, y]) => [x! / 1200, y! / 1600] as const,
)

export async function upload(page: Page, buffer: Buffer, name = 'page.jpg', mimeType = 'image/jpeg') {
  await page.getByLabel('Photos to scan').setInputFiles({ name, mimeType, buffer })
}

export const handle = (page: Page, name: string) => page.getByRole('button', { name: `${name} corner` })

/** The four corner handles, as fractions of the photo's displayed size. */
export async function handlePositions(page: Page): Promise<[number, number][]> {
  const photo = (await page.getByAltText('Your photo').boundingBox())!
  const positions: [number, number][] = []
  for (const name of ['Top left', 'Top right', 'Bottom right', 'Bottom left']) {
    const box = (await handle(page, name).boundingBox())!
    positions.push([
      (box.x + box.width / 2 - photo.x) / photo.width,
      (box.y + box.height / 2 - photo.y) / photo.height,
    ])
  }
  return positions
}

export function expectNear(actual: number[][], expected: readonly (readonly number[])[], tolerance: number) {
  expect(actual).toHaveLength(expected.length)
  actual.forEach(([x, y], i) =>
    expect(Math.hypot(x! - expected[i]![0]!, y! - expected[i]![1]!), `corner ${i}`).toBeLessThan(tolerance),
  )
}

/** Size of a displayed picture, and how white it is near its four corners (0 to 255). */
export function inspect(image: Locator) {
  return image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    // WebKit sometimes draws nothing at first. These pictures are never see-through.
    for (let tries = 0; tries < 100; tries += 1) {
      context.drawImage(img, 0, 0)
      if (context.getImageData(12, 12, 1, 1).data[3] === 255) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const right = canvas.width - 12
    const bottom = canvas.height - 12
    const whiteness = [[12, 12], [right, 12], [12, bottom], [right, bottom]].map(
      ([x, y]) => context.getImageData(x!, y!, 1, 1).data[1]!,
    )
    return { width: canvas.width, height: canvas.height, darkestCorner: Math.min(...whiteness) }
  })
}

/**
 * Fills storage with finished scans, one for each list of page heights, without cleaning
 * up real photos. Pages are told apart by their shape. The first scan ends up on top.
 */
export async function seed(page: Page, scans: Record<string, number[]>) {
  await page.evaluate(async (scans) => {
    const paint = async (height: number) => {
      const canvas = new OffscreenCanvas(100, height)
      const context = canvas.getContext('2d')!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 100, height)
      return canvas.convertToBlob({ type: 'image/jpeg' })
    }
    const names = Object.keys(scans)
    const all = await Promise.all(names.map(async (name) => ({ name, pictures: await Promise.all(scans[name]!.map(paint)) })))
    await new Promise<void>((resolve) => {
      const request = indexedDB.open('doctools')
      request.onsuccess = () => {
        const tx = request.result.transaction(['documents', 'pages', 'pictures'], 'readwrite')
        const corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
        all.forEach(({ name, pictures }, place) => {
          const pageIds = pictures.map((_, i) => `${name} ${i}`)
          const time = Date.now() - place * 1000
          tx.objectStore('documents').put({ id: name, name, created: time, updated: time, pageIds }, name)
          pictures.forEach((picture, i) => {
            const id = pageIds[i]!
            tx.objectStore('pages').put({ id, documentId: name, look: 'color', turns: 0, corners, revision: 1 }, id)
            for (const kind of ['photo', 'finished', 'thumb']) tx.objectStore('pictures').put(picture, [id, kind])
          })
        })
        tx.oncomplete = () => (request.result.close(), resolve())
      }
    })
  }, scans)
  await page.reload()
}

/** Taps Save in the open dialog, and returns the file. */
export async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save' }).click()])
  return { name: downloadName(file), content: readFileSync(await file.path()) }
}
