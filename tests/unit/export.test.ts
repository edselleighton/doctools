import { crc32 as nodeCrc32 } from 'node:zlib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it, vi } from 'vitest'
import { describeSize } from '../../src/files/names'
import { makeFiles, sameSource, type Choice, type ExportSource } from '../../src/scanner/export/files'
import { layOut, makePdf, readJpeg } from '../../src/files/pdf'
import { makeWord } from '../../src/scanner/export/word'
import { crc32, makeZip } from '../../src/files/zip'
import { sample } from '../support/scan'

/** The start of a JPEG of some size. There is no picture in it. */
function header(width: number, height: number, channels = 3) {
  const size = [height >> 8, height & 255, width >> 8, width & 255]
  const other = [0xff, 0xc4, 0, 4, 1, 2] // Must not be taken for the frame, though it looks like one.
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, ...other, 0xff, 0xff, 0xc2, 0, 17, 8, ...size, channels, 0, 0, 0, 0, 0, 0, 0, 0, 0])
}
const jpeg = (width: number, height: number, channels = 3) => new Blob([header(width, height, channels)])
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

async function open(pdf: Blob) {
  const document = await getDocument({ data: await bytes(pdf), useSystemFonts: false, stopAtErrors: true }).promise
  const pages = await Promise.all(Array.from({ length: document.numPages }, (_, i) => document.getPage(i + 1)))
  return { document, sizes: pages.map(({ view }) => view.slice(2).map(Math.round)), pages }
}

it('reads the size of a JPEG, and refuses anything else', () => {
  expect(readJpeg(header(1200, 1600))).toEqual({ width: 1200, height: 1600, channels: 3 })
  expect(readJpeg(header(300, 200, 1))).toEqual({ width: 300, height: 200, channels: 1 })
  expect(readJpeg(new Uint8Array(sample))).toEqual({ width: 1200, height: 1600, channels: 3 })
  for (const wrong of [new Uint8Array(), new Uint8Array(50), header(0, 10), header(10, 10, 4), header(10, 10).slice(0, 18)]) {
    expect(() => readJpeg(wrong)).toThrow('A page could not be read')
  }
})

it('makes a PDF that another program can read, with the pictures unchanged', async () => {
  const photo = new Blob([new Uint8Array(sample)])
  const pdf = await makePdf([photo, jpeg(200, 100), jpeg(100, 200, 1)], 'a4', 'Résumé (日本) \\')
  const { document, sizes, pages } = await open(pdf)
  expect(sizes).toEqual([[595, 842], [842, 595], [595, 842]]) // The second lies on its side.
  expect((await document.getMetadata()).info).toMatchObject({ Title: 'Résumé (日本) \\' })
  expect((await pages[0]!.getOperatorList()).fnArray).toContain(OPS.paintImageXObject)
  expect(Buffer.from(await pdf.arrayBuffer()).includes(sample)).toBe(true)
  // Every entry of the index leads to its object.
  const text = Buffer.from(await pdf.arrayBuffer()).toString('latin1')
  const starts = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map(([, start]) => Number(start))
  expect(starts).toHaveLength(12)
  starts.forEach((start, i) => expect(text.slice(start).startsWith(`${i + 1} 0 obj\n`)).toBe(true))
  await document.loadingTask.destroy()
})

it('offers other paper sizes', async () => {
  const pages = [jpeg(100, 200), jpeg(200, 100)]
  expect((await open(await makePdf(pages, 'letter', 'x'))).sizes).toEqual([[612, 792], [792, 612]])
  expect((await open(await makePdf(pages, 'fit', 'x'))).sizes).toEqual([[421, 842], [842, 421]])
})

it('centers the picture without cutting or stretching it', () => {
  const { sheet, x, y, w, h } = layOut(100, 100, 'letter')
  expect({ sheet, x, y, w, h }).toEqual({ sheet: [612, 792], x: 0, y: 90, w: 612, h: 612 })
})

it('makes a zip that holds every file unchanged', async () => {
  const text = new TextEncoder()
  const files = [new File(['first'], 'Résumé - 01.jpg'), new File([new Uint8Array(sample)], 'b.jpg')]
  const zip = Buffer.from(await (await makeZip(files.map((file) => ({ name: file.name, content: file })), new Date(2026, 11, 27, 13, 45, 10))).arrayBuffer())
  const end = zip.length - 22
  expect(zip.readUInt32LE(end)).toBe(0x06054b50)
  expect(zip.readUInt16LE(end + 10)).toBe(2)
  let entry = zip.readUInt32LE(end + 16)
  expect(entry + zip.readUInt32LE(end + 12)).toBe(end)
  for (const file of files) {
    const content = await bytes(file)
    const name = Buffer.from(text.encode(file.name))
    const start = zip.readUInt32LE(entry + 42)
    expect(zip.readUInt32LE(entry)).toBe(0x02014b50)
    expect(zip.readUInt32LE(start)).toBe(0x04034b50)
    expect(zip.subarray(start + 4, start + 30)).toEqual(zip.subarray(entry + 6, entry + 32)) // Both descriptions agree.
    expect(zip.readUInt32LE(start + 14)).toBe(nodeCrc32(content))
    expect(zip.readUInt16LE(start + 10)).toBe((13 << 11) | (45 << 5) | 5)
    expect(zip.readUInt16LE(start + 12)).toBe((46 << 9) | (12 << 5) | 27)
    expect(zip.subarray(start + 30, start + 30 + name.length)).toEqual(name)
    const data = start + 30 + name.length
    expect(zip.subarray(data, data + content.length).equals(content)).toBe(true)
    entry += 46 + name.length
  }
  expect(entry).toBe(end)
  expect(crc32(text.encode('123456789'))).toBe(0xcbf43926)
})

/** The files in an uncompressed zip. */
async function unzip(zip: Blob) {
  const content = Buffer.from(await zip.arrayBuffer())
  const files: Record<string, Buffer> = {}
  for (let at = 0; content.readUInt32LE(at) === 0x04034b50; ) {
    const name = at + 30
    const data = name + content.readUInt16LE(at + 26)
    const end = data + content.readUInt32LE(at + 18)
    files[content.subarray(name, data).toString()] = content.subarray(data, end)
    at = end
  }
  return files
}

it('makes a Word document with one unchanged picture on each page', async () => {
  const files = await unzip(await makeWord([new Blob([new Uint8Array(sample)]), jpeg(200, 100)], 'a4'))
  expect(Object.keys(files)).toEqual([
    '[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/media/page1.jpg', 'word/media/page2.jpg',
  ])
  expect(files['word/media/page1.jpg']!.equals(sample)).toBe(true)
  const text = files['word/document.xml']!.toString()
  expect([...text.matchAll(/<w:pgSz w:w="(\d+)" w:h="(\d+)"( w:orient="landscape")?/g)].map(([, w, h, wide]) => [w, h, !!wide])).toEqual([
    ['11906', '16838', false],
    ['16838', '11906', true],
  ])
  expect([...text.matchAll(/r:embed="(\w+)"/g)].map(([, id]) => id)).toEqual(['rId1', 'rId2'])
  // The first keeps its shape, 3 to 4.
  const [, across, down] = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(text)!
  expect(Number(across) / Number(down)).toBeCloseTo(0.75, 4)
})

it('leaves room below a picture as high as the sheet, or Word adds an empty page', async () => {
  for (const paper of ['a4', 'letter', 'fit'] as const) {
    const text = (await unzip(await makeWord([jpeg(100, 300)], paper)))['word/document.xml']!.toString()
    const sheet = Number(/w:h="(\d+)"/.exec(text)![1]) / 20
    const picture = Number(/cy="(\d+)"/.exec(text)![1]) / 12700
    expect(sheet - picture).toBeCloseTo(6, 0)
  }
})

const scan = (numbers: number[], only?: number): ExportSource => ({
  name: 'Rent/May',
  total: 3,
  only,
  pages: numbers.map((number) => ({ key: `${number}`, number, picture: jpeg(100, 100 + number) })),
})
const tools = () => ({ shrink: vi.fn(async () => jpeg(10, 10)), toPng: vi.fn(async () => new Blob(['png'])), onPage: vi.fn(), wanted: () => true })
const names = async (source: ExportSource, choice: Partial<Choice>) => {
  const made = await makeFiles(source, { format: 'pdf', paper: 'a4', size: 'sharp', ...choice }, tools())
  return [made!.save.name, ...made!.share.map(({ name }) => name)]
}

it('names files after the scan, with page numbers where needed', async () => {
  expect(await names(scan([1, 2, 3]), {})).toEqual(['Rent May.pdf', 'Rent May.pdf'])
  expect(await names(scan([1, 3]), { format: 'jpg' })).toEqual(['Rent May.zip', 'Rent May - 01.jpg', 'Rent May - 03.jpg'])
  expect(await names(scan([2], 2), {})).toEqual(['Rent May - 02.pdf', 'Rent May - 02.pdf'])
  expect(await names(scan([2], 2), { format: 'jpg' })).toEqual(['Rent May - 02.jpg', 'Rent May - 02.jpg'])
  expect(await names({ ...scan([1]), total: 1 }, { format: 'jpg' })).toEqual(['Rent May.jpg', 'Rent May.jpg'])
  expect(await names(scan([1, 3]), { format: 'png' })).toEqual(['Rent May.zip', 'Rent May - 01.png', 'Rent May - 03.png'])
  expect(await names(scan([2], 2), { format: 'png' })).toEqual(['Rent May - 02.png', 'Rent May - 02.png'])
  expect(await names(scan([1, 2, 3]), { format: 'docx' })).toEqual(['Rent May.docx', 'Rent May.docx'])
})

it('makes smaller copies only when asked, and stops when the files are not wanted any more', async () => {
  const choice: Choice = { format: 'pdf', paper: 'a4', size: 'small' }
  const all = tools()
  await makeFiles(scan([1, 2, 3]), choice, all)
  expect(all.shrink).toHaveBeenCalledTimes(3)
  expect(all.onPage.mock.calls).toEqual([[1], [2], [3]])
  const stopped = { ...tools(), wanted: () => false }
  expect(await makeFiles(scan([1, 2, 3]), choice, stopped)).toBeUndefined()
  expect(stopped.shrink).toHaveBeenCalledTimes(1)
  const sharp = tools()
  await makeFiles(scan([1]), { ...choice, size: 'sharp' }, sharp)
  expect(sharp.shrink).not.toHaveBeenCalled()
  const png = tools()
  await makeFiles(scan([1]), { ...choice, format: 'png' }, png)
  expect(png.toPng).toHaveBeenCalledWith(expect.objectContaining({ number: 1 }), 'small')
  expect(png.shrink).not.toHaveBeenCalled() // A PNG of a JPEG saved twice would look worse for nothing.
})

it('tells whether anything about a scan changed', () => {
  expect(sameSource(undefined, scan([1]))).toBe(false)
  expect(sameSource(scan([1, 2]), scan([1, 2]))).toBe(true)
  expect(sameSource(scan([1, 2]), scan([2, 1]))).toBe(false)
  expect(sameSource(scan([1]), scan([1, 2]))).toBe(false)
  expect(sameSource(scan([1]), { ...scan([1]), name: 'Other' })).toBe(false)
  const turned = scan([1])
  turned.pages[0]!.key = 'newer'
  expect(sameSource(scan([1]), turned)).toBe(false)
})

it('describes sizes', () => {
  expect([12, 45_600, 999_700, 2_440_000].map(describeSize)).toEqual(['1 KB', '46 KB', '1.0 MB', '2.4 MB'])
})

it('refuses more than a zip file has room for', async () => {
  const huge = { name: 'a', content: { size: 3_000_000_000 } as Blob }
  await expect(makeZip([huge, huge])).rejects.toThrow('too much for one zip')
  await expect(makeZip(Array(65_536).fill({ name: 'a', content: new Blob() }))).rejects.toThrow('too much for one zip')
})
