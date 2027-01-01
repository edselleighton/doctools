import { layOut, readJpeg, type Paper } from '../../files/pdf'
import { makeZip } from '../../files/zip'

/** Word puts a line of text around each picture. Without some room for it, an empty page follows. */
const LINE = 6

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006'
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** Word counts paper in twentieths of a point, and pictures in 12700ths. */
const paperUnits = (points: number) => Math.round(points * 20)
const pictureUnits = (points: number) => Math.round(points * 12700)

/** Puts JPEGs in a Word document, one on each page, without changing them. */
export async function makeWord(pictures: Blob[], paper: Paper): Promise<Blob> {
  const paragraphs: string[] = []
  let last = ''
  for (const [i, picture] of pictures.entries()) {
    const id = i + 1
    const { width, height } = readJpeg(new Uint8Array(await picture.slice(0, 256 * 1024).arrayBuffer()))
    const { sheet, w, h } = layOut(width, height, paper)
    const [across, down] = sheet as [number, number]
    const scale = Math.min(1, (down - LINE) / h)
    const size = `cx="${pictureUnits(w * scale)}" cy="${pictureUnits(h * scale)}"`
    // Every page is a section of its own, so that it can lie on its side.
    const section =
      `<w:sectPr><w:pgSz w:w="${paperUnits(across)}" w:h="${paperUnits(down)}"${across > down ? ' w:orient="landscape"' : ''}/>` +
      '<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/><w:vAlign w:val="center"/></w:sectPr>'
    const final = id === pictures.length
    if (final) last = section
    paragraphs.push(
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>' +
        `<w:rPr><w:sz w:val="2"/></w:rPr>${final ? '' : section}</w:pPr><w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing>` +
        `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${id}" name="Page ${id}" descr="Scanned page ${id}"/>` +
        `<a:graphic><a:graphicData uri="${DRAWING}/picture"><pic:pic>` +
        `<pic:nvPicPr><pic:cNvPr id="${id}" name="Page ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',
    )
  }

  const text = (name: string, content: string) => ({ name, content: new Blob([XML + content]) })
  return makeZip([
    text(
      '[Content_Types].xml',
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${MAIN}.main+xml"/></Types>`,
    ),
    text(
      '_rels/.rels',
      `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    text(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OFFICE}" ` +
        `xmlns:wp="${DRAWING}/wordprocessingDrawing" xmlns:a="${DRAWING}/main" xmlns:pic="${DRAWING}/picture">` +
        `<w:body>${paragraphs.join('')}${last}</w:body></w:document>`,
    ),
    text(
      'word/_rels/document.xml.rels',
      `<Relationships xmlns="${PACKAGE}/relationships">` +
        pictures.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/image" Target="media/page${i + 1}.jpg"/>`).join('') +
        '</Relationships>',
    ),
    ...pictures.map((content, i) => ({ name: `word/media/page${i + 1}.jpg`, content })),
  ])
}

export const WORD_TYPE = MAIN
