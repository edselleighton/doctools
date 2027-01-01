/** `fit` makes each sheet the shape of its page. */
export type Paper = 'a4' | 'letter' | 'fit'

/** Width and height of an upright sheet in points, 72 to an inch. */
const SHEETS = { a4: [595.28, 841.89], letter: [612, 792] } as const

export interface JpegInfo {
  width: number
  height: number
  /** 1 for shades of gray, 3 for color. */
  channels: number
}

/** Reads what a PDF has to say about a JPEG from the start of the file. */
export function readJpeg(bytes: Uint8Array): JpegInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 2
  while (at + 10 <= bytes.length && view.getUint16(0) === 0xffd8 && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at += 1 // Padding.
      continue
    }
    // The frame header. C4, C8 and CC lie in the same range but mean something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const info = { height: view.getUint16(at + 5), width: view.getUint16(at + 7), channels: bytes[at + 9]! }
      if (info.width > 0 && info.height > 0 && (info.channels === 1 || info.channels === 3)) return info
      break
    }
    at += 2 + view.getUint16(at + 2)
  }
  throw new Error('A page could not be read')
}

/** The sheet, and where the picture goes on it: as large as fits, in the middle. */
export function layOut(width: number, height: number, paper: Paper) {
  const [short, long] = SHEETS[paper === 'letter' ? 'letter' : 'a4']
  const wide = width > height
  const [boxWidth, boxHeight] = wide ? [long, short] : [short, long]
  const scale = Math.min(boxWidth / width, boxHeight / height)
  const [w, h] = [width * scale, height * scale]
  if (paper === 'fit') return { sheet: [w, h], x: 0, y: 0, w, h }
  return { sheet: [boxWidth, boxHeight], x: (boxWidth - w) / 2, y: (boxHeight - h) / 2, w, h }
}

const number = (value: number) => String(Math.round(value * 100) / 100)

/** Text of any language, written as UTF-16 in hexadecimal so that nothing in it needs escaping. */
function text(value: string) {
  let hex = 'FEFF'
  for (let i = 0; i < value.length; i += 1) hex += value.charCodeAt(i).toString(16).padStart(4, '0')
  return `<${hex.toUpperCase()}>`
}

/**
 * Puts JPEGs in a PDF, one on each page, without changing them. The result refers to the
 * pictures rather than holding copies, so that a long scan fits in a phone's memory.
 */
export async function makePdf(pictures: Blob[], paper: Paper, title: string): Promise<Blob> {
  const parts: BlobPart[] = []
  const starts: number[] = []
  let size = 0
  function add(part: string | Uint8Array<ArrayBuffer> | Blob) {
    const bytes = typeof part === 'string' ? new TextEncoder().encode(part) : part
    parts.push(bytes)
    size += bytes instanceof Blob ? bytes.size : bytes.length
  }
  /** Objects are numbered from 1, in the order they are added. */
  function object(content: string, stream?: string | Blob) {
    starts.push(size)
    add(`${starts.length} 0 obj\n${content}\n`)
    if (stream !== undefined) {
      add('stream\n')
      add(stream)
      add('\nendstream\n')
    }
    add('endobj\n')
  }

  add('%PDF-1.4\n%')
  add(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a])) // Tells other programs that this is not plain text.
  const first = 4
  object('<< /Type /Catalog /Pages 2 0 R >>')
  object(`<< /Type /Pages /Count ${pictures.length} /Kids [${pictures.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>`)
  object(`<< /Title ${text(title)} >>`)

  for (const [i, picture] of pictures.entries()) {
    const { width, height, channels } = readJpeg(new Uint8Array(await picture.slice(0, 256 * 1024).arrayBuffer()))
    const { sheet, x, y, w, h } = layOut(width, height, paper)
    const id = first + i * 3
    const drawing = `q ${number(w)} 0 0 ${number(h)} ${number(x)} ${number(y)} cm /Page Do Q`
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${sheet.map((side) => number(side!)).join(' ')}] ` +
        `/Resources << /XObject << /Page ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    )
    object(`<< /Length ${drawing.length} >>`, drawing)
    object(
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 ` +
        `/ColorSpace /${channels === 1 ? 'DeviceGray' : 'DeviceRGB'} /Filter /DCTDecode /Length ${picture.size} >>`,
      picture,
    )
  }

  const index = size
  const entries = starts.map((start) => `${String(start).padStart(10, '0')} 00000 n \n`)
  add(`xref\n0 ${starts.length + 1}\n0000000000 65535 f \n${entries.join('')}`)
  add(`trailer\n<< /Size ${starts.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${index}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
