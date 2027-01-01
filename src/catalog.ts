import type { IconName } from './Icon'

export type Tool = { id: string; name: string; about: string; icon: IconName }

/** The tools version 1 will have. */
export const READY: Tool[] = [
  { id: 'scan', name: 'Scan document', about: 'Photograph pages and get clean, straight scans.', icon: 'scan' },
  { id: 'images-to-pdf', name: 'Images to PDF', about: 'Put photos in order and save them as one PDF.', icon: 'toPdf' },
  { id: 'pdf-to-images', name: 'PDF to images', about: 'Save PDF pages as JPG or PNG pictures.', icon: 'toImage' },
]

/** Ideas for later versions. Trim this list freely: nothing else depends on it. */
export const LATER: { title: string; tools: Tool[] }[] = [
  {
    title: 'Arrange pages',
    tools: [
      { id: 'merge', name: 'Merge PDF', about: 'Join several PDFs into one.', icon: 'merge' },
      { id: 'split', name: 'Split PDF', about: 'Break one PDF into smaller ones.', icon: 'split' },
      { id: 'organize', name: 'Organize pages', about: 'Move, add or delete pages.', icon: 'pages' },
      { id: 'rotate', name: 'Rotate PDF', about: 'Turn pages the right way up.', icon: 'rotate' },
      { id: 'crop', name: 'Crop PDF', about: 'Trim the edges of pages.', icon: 'crop' },
      { id: 'compress', name: 'Compress PDF', about: 'Make a PDF smaller to send.', icon: 'compress' },
      { id: 'repair', name: 'Repair PDF', about: 'Try to rescue a damaged file.', icon: 'repair' },
    ],
  },
  {
    title: 'Mark up and protect',
    tools: [
      { id: 'edit', name: 'Edit PDF', about: 'Add text, pictures and drawings.', icon: 'edit' },
      { id: 'sign', name: 'Sign PDF', about: 'Place your signature on a page.', icon: 'sign' },
      { id: 'forms', name: 'Fill forms', about: 'Type into the boxes of a form.', icon: 'form' },
      { id: 'watermark', name: 'Watermark', about: 'Stamp text or a logo on pages.', icon: 'stamp' },
      { id: 'numbers', name: 'Page numbers', about: 'Number the pages of a PDF.', icon: 'numbers' },
      { id: 'redact', name: 'Redact PDF', about: 'Black out private details for good.', icon: 'redact' },
      { id: 'protect', name: 'Protect PDF', about: 'Lock a PDF with a password.', icon: 'lock' },
      { id: 'unlock', name: 'Unlock PDF', about: 'Remove a password you know.', icon: 'unlock' },
    ],
  },
  {
    title: 'Convert files',
    tools: [
      { id: 'image-format', name: 'Change image type', about: 'Switch between JPG, PNG and more.', icon: 'swap' },
      { id: 'word-to-pdf', name: 'Word to PDF', about: 'Save a Word file as a PDF.', icon: 'text' },
      { id: 'excel-to-pdf', name: 'Excel to PDF', about: 'Save a spreadsheet as a PDF.', icon: 'table' },
      { id: 'slides-to-pdf', name: 'PowerPoint to PDF', about: 'Save slides as a PDF.', icon: 'slides' },
      { id: 'pdf-to-word', name: 'PDF to Word', about: 'Get text you can edit.', icon: 'text' },
      { id: 'pdf-to-excel', name: 'PDF to Excel', about: 'Pull tables into a spreadsheet.', icon: 'table' },
      { id: 'pdf-to-slides', name: 'PDF to PowerPoint', about: 'Turn pages into slides.', icon: 'slides' },
      { id: 'web-to-pdf', name: 'Web page to PDF', about: 'Keep a copy of a web page.', icon: 'web' },
      { id: 'archive', name: 'PDF to PDF/A', about: 'Make a copy for long storage.', icon: 'archive' },
    ],
  },
  {
    title: 'Read and compare',
    tools: [
      { id: 'ocr', name: 'Make searchable', about: 'Find and copy text in scans.', icon: 'search' },
      { id: 'compare', name: 'Compare PDFs', about: 'See what changed between two files.', icon: 'compare' },
      { id: 'markdown', name: 'PDF to Markdown', about: 'Get plain text with headings.', icon: 'hash' },
      { id: 'summary', name: 'Summarize', about: 'Get the main points of a PDF.', icon: 'list' },
      { id: 'translate', name: 'Translate', about: 'Read a PDF in another language.', icon: 'translate' },
    ],
  },
]
