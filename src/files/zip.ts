const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
  return value
})

/** The checksum that a zip file keeps of each file in it. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) crc = TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Writes numbers of 2 or 4 bytes, smallest part first. */
function pack(fields: [bytes: 2 | 4, value: number][]) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [bytes]) => sum + bytes, 0)))
  let at = 0
  for (const [bytes, value] of fields) {
    if (bytes === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += bytes
  }
  return view.buffer
}

const MOST_FILES = 65_535
const MOST_BYTES = 4_000_000_000

export interface ZipEntry {
  /** May have folders in it, separated by slashes. */
  name: string
  content: Blob
}

/** Puts files in a zip as they are: pictures do not get any smaller. Like the PDF, it refers to them. */
export async function makeZip(files: ZipEntry[], now = new Date()): Promise<Blob> {
  const parts: BlobPart[] = []
  const directory: BlobPart[] = []
  let size = 0
  let directorySize = 0
  // The sizes and counts below have no room for more.
  if (files.length > MOST_FILES || files.reduce((sum, { content }) => sum + content.size, 0) > MOST_BYTES) throw new Error('This is too much for one zip file.')
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()

  for (const { name: path, content } of files) {
    const name = new TextEncoder().encode(path)
    const crc = crc32(new Uint8Array(await content.arrayBuffer()))
    const about: [2 | 4, number][] = [
      [2, 20], // The version needed to open it.
      [2, 0x0800], // Names are UTF-8.
      [2, 0], // Not compressed.
      [2, time],
      [2, day],
      [4, crc],
      [4, content.size],
      [4, content.size],
      [2, name.length],
      [2, 0],
    ]
    const header = pack([[4, 0x04034b50], ...about])
    const entry = pack([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, size]])
    parts.push(header, name, content)
    directory.push(entry, name)
    size += header.byteLength + name.length + content.size
    directorySize += entry.byteLength + name.length
  }
  const end = pack([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, directorySize], [4, size], [2, 0]])
  return new Blob([...parts, ...directory, end], { type: 'application/zip' })
}
