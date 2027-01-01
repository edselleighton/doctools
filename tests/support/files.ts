import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import type { Download, Page } from '@playwright/test'

/** The name of a download. WebKit on Linux puts underscores in place of spaces, which Safari does not. */
export const downloadName = (download: Download) => download.suggestedFilename().replaceAll('_', ' ')

/** Presses Save, and gives back the file. */
export async function save(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const coming = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save', exact: true }).click()
  const download = await coming
  return { name: downloadName(download), bytes: readFileSync(await download.path()) }
}

/** The files in a zip, by name. */
export function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'))
  const files = new Map<string, Buffer>()
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i += 1) {
    const [size, nameSize, extraSize, noteSize] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32)]
    const local = zip.readUInt32LE(at + 42)
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const content = zip.subarray(from, from + size)
    files.set(zip.toString('utf8', at + 46, at + 46 + nameSize), zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(content) : content)
    at += 46 + nameSize + extraSize + noteSize
  }
  return files
}

/** Makes a photo of one colour. */
export async function paint(page: Page, width: number, height: number, color = '#c00'): Promise<Buffer> {
  const bytes = await page.evaluate(async ([width, height, color]) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')!
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  }, [width, height, color] as const)
  return Buffer.from(bytes)
}

/** Size of a picture, and which part of it is not white. */
export async function look(page: Page, picture: Buffer) {
  return page.evaluate(async (text) => {
    const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 128) dark += 1
    return { width: canvas.width, height: canvas.height, ink: dark / (canvas.width * canvas.height) }
  }, picture.toString('base64'))
}

/** Notes everything that the security rules of the site stopped, and every error. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}
