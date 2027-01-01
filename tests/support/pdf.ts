interface PdfPage {
  width: number
  height: number
  /** Drawing instructions. */
  draw?: string
}

const standard = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'

/** Writes a small PDF. Its font F1 is not in the file, like in many real ones. */
export function makeTestPdf(pages: PdfPage[], { font = standard, locked = false } = {}): Buffer {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', font]
  const kids = pages.map(({ width, height, draw = '' }) => {
    objects.push(`<< /Length ${Buffer.byteLength(draw, 'latin1')} >>\nstream\n${draw}\nendstream`)
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`)
    return `${objects.length} 0 R`
  })
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`
  const nonsense = `<${'5a'.repeat(32)}>` // Fits no password, so one is asked for.
  if (locked) objects.push(`<< /Filter /Standard /V 1 /R 2 /O ${nonsense} /U ${nonsense} /P -4 >>`)

  let file = '%PDF-1.7\n'
  const places = objects.map((object, i) => {
    const place = file.length
    file += `${i + 1} 0 obj\n${object}\nendobj\n`
    return `${String(place).padStart(10, '0')} 00000 n \n`
  })
  const start = file.length
  const extra = locked ? ` /Encrypt ${objects.length} 0 R /ID [<00> <00>]` : ''
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.join('')}`
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${extra} >>\nstartxref\n${start}\n%%EOF\n`
  return Buffer.from(file, 'latin1')
}

/** Upright pages of 360 by 720 points, which is 750 by 1500 pixels at 150 dpi, each with its number. */
export const plainPages = (count: number): PdfPage[] =>
  Array.from({ length: count }, (_, i) => ({ width: 360, height: 720, draw: `BT /F1 200 Tf 20 300 Td (${i + 1}) Tj ET` }))

/** A font for Japanese text that is not in the file, which needs a list of characters from the app. */
export const japanese = '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UTF16-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /FontDescriptor << /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >> >>] >>'
