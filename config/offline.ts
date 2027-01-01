import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

const SOURCE = new URL('./service-worker.js', import.meta.url)

/** Never asked for by the app itself. */
const LEFT_OUT = [/^404\.html$/, /^_headers$/, /^sw\.js$/, /(^|\/)LICENSE/]

const checksum = (content: Buffer) => `sha256-${createHash('sha256').update(content).digest('base64')}`

/** Puts a service worker in a built site that keeps the site's files for offline use, also those of tools that were never opened. */
export function writeServiceWorker(folder: string) {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(folder, '/').length).replaceAll('\\', '/'))
    .filter((path) => !LEFT_OUT.some((pattern) => pattern.test(path)))
    .sort()
    // Asking for /index.html leads to a redirect, which may not be used for opening the app.
    .map((path) => [path === 'index.html' ? '/' : `/${path}`, checksum(readFileSync(join(folder, path)))])
  let code = readFileSync(SOURCE, 'utf8')
  for (const [mark, value] of [
    ["'__FILES__'", JSON.stringify(files, null, 2)],
    ["'__HEADERS__'", JSON.stringify(checksum(readFileSync(join(folder, '_headers'))))],
  ] as const) {
    if (code.split(mark).length !== 2) throw new Error(`Service worker: ${mark} not found once`)
    code = code.replace(mark, () => value)
  }
  writeFileSync(join(folder, 'sw.js'), code)
  return files.map(([path]) => path!)
}

/** Adds the service worker at the end of the build. The dev server has none. */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    writeBundle({ dir }) {
      writeServiceWorker(dir!)
    },
  }
}
