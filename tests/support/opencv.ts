import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { patchOpenCv } from '../../scripts/patch-opencv.mjs'
import type { Cv } from '../../src/scanner/imaging/page'

export const originalOpenCv = new URL('../../node_modules/@techstark/opencv-js/dist/opencv.js', import.meta.url)

/**
 * Loads the same patched OpenCV that the app uses, but in Node. It stays wrapped in
 * an object because it has a `then` method, which would make `await` wait forever.
 */
export async function loadOpenCv(): Promise<{ cv: Cv }> {
  const folder = mkdtempSync(join(tmpdir(), 'doctools-'))
  try {
    const { module, wasm } = patchOpenCv(readFileSync(originalOpenCv, 'utf8'))
    const file = join(folder, 'opencv.mjs')
    writeFileSync(file, module)
    // OpenCV expects these when it runs in Node rather than a browser.
    Object.assign(globalThis, { require: createRequire(import.meta.url), __dirname: folder })
    const loader = await import(/* @vite-ignore */ pathToFileURL(file).href)
    return await loader.default(wasm)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
