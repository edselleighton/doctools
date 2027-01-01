/** Copies the OpenCV and PDF.js files the app serves itself into public/vendor. */
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, statSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { patchOpenCv } from './patch-opencv.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const packages = join(root, 'node_modules')
const vendor = join(root, 'public', 'vendor')
const MAX_BYTES = 24 * 1024 * 1024 // Cloudflare Pages rejects files over 25 MiB.

rmSync(vendor, { recursive: true, force: true })
mkdirSync(vendor, { recursive: true })

const { module, wasm } = patchOpenCv(readFileSync(join(packages, '@techstark/opencv-js/dist/opencv.js'), 'utf8'))
writeFileSync(join(vendor, 'opencv.js'), module)
writeFileSync(join(vendor, 'opencv.wasm'), wasm)

// What some PDFs need to be drawn: characters of Asian languages, fonts they leave out, and decoders of pictures.
for (const folder of ['cmaps', 'standard_fonts', 'iccs']) cpSync(join(packages, 'pdfjs-dist', folder), join(vendor, 'pdfjs', folder), { recursive: true })
mkdirSync(join(vendor, 'pdfjs', 'wasm'))
for (const name of readdirSync(join(packages, 'pdfjs-dist', 'wasm'))) {
  if (/^(jbig2|openjpeg|qcms_bg)\.wasm$|^LICENSE_(?!.*QUICKJS)/.test(name)) copyFileSync(join(packages, 'pdfjs-dist', 'wasm', name), join(vendor, 'pdfjs', 'wasm', name))
}

const sizes = {}
for (const entry of readdirSync(vendor, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const { size } = statSync(join(entry.parentPath, entry.name))
  if (size > MAX_BYTES) throw new Error(`${entry.name} is too large to host: ${size} bytes`)
  const part = entry.parentPath === vendor ? 'opencv' : 'pdfjs'
  sizes[part] = (sizes[part] ?? 0) + size
}
for (const [part, size] of Object.entries(sizes)) console.log(`vendor: ${part} ${(size / 1e6).toFixed(1)} MB`)
