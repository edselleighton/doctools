import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { preview, type Plugin } from 'vite'
import { parseSiteHeaders } from '../../config/headers'
import { writeServiceWorker } from '../../config/offline'
import { inspect, sample, seed, upload } from '../support/scan'
import { makeTestPdf, plainPages } from '../support/pdf'

test.use({ serviceWorkers: 'allow' })

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const edition = (page: Page) => page.locator('meta[name=edition]')
const recent = (page: Page, name: string) => page.getByRole('link', { name })
/** Goes from Home to the scanner. */
const openScanner = (page: Page) => page.getByRole('link', { name: /^Scan document/ }).click()
const notice = (page: Page) => page.getByText('A new version is ready')

/** Waits until the app is on the device. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready
    while (!navigator.serviceWorker.controller) await new Promise((resolve) => setTimeout(resolve, 50))
  })

/** The files on the device, without their checksums. */
const files = (page: Page) =>
  page.evaluate(async () => (await (await caches.open('doctools-files')).keys()).map(({ url }) => new URL(url).pathname))

/** Serves a copy of the built site, whose files a test can change. `fault` is code to break its service worker with. */
async function host(fault = '') {
  const folder = mkdtempSync(join(tmpdir(), 'doctools-'))
  cpSync('dist', folder, { recursive: true })
  // Breaks the service worker, but only once its files are kept.
  if (fault) writeFileSync(join(folder, 'sw.js'), `${readFileSync(join(folder, 'sw.js'), 'utf8')}\nself.addEventListener('activate', () => { ${fault} })`)
  const headers = parseSiteHeaders(readFileSync(join(folder, '_headers'), 'utf8'))
  let wait: Promise<void> | undefined
  const slow: Plugin = {
    name: 'slow',
    configurePreviewServer: ({ middlewares }) =>
      void middlewares.use((request, _, next) => void (request.url === '/icon.svg' ? Promise.resolve(wait).then(() => next()) : next())),
  }
  const server = await preview({ configFile: false, plugins: [slow], logLevel: 'silent', build: { outDir: folder }, preview: { host: 'localhost', port: 4273, headers } })
  const index = join(folder, 'index.html')
  return {
    address: server.resolvedUrls!.local[0]!,
    /** Publishes a version that says its name in the page. `done` is false for one whose files are not all there yet. */
    publish(title: string, done = true) {
      const old = readFileSync(index)
      writeFileSync(index, old.toString().replace(/<meta name="edition"[^>]*>|(?=<title>)/, `<meta name="edition" content="${title}">`))
      writeServiceWorker(folder)
      if (!done) writeFileSync(index, old)
    },
    /** Gives the image tools another name, as when they change. Returns the old one, which the site no longer has. */
    renameTools() {
      const names = readdirSync(join(folder, 'assets'))
      const old = names.find((name) => name.startsWith('opencv.worker-'))!
      renameSync(join(folder, 'assets', old), join(folder, 'assets', 'opencv.worker-new.js'))
      const user = names.map((name) => join(folder, 'assets', name)).find((path) => path.endsWith('.js') && !path.endsWith(old) && readFileSync(path, 'utf8').includes(old))!
      writeFileSync(user, readFileSync(user, 'utf8').replace(old, 'opencv.worker-new.js'))
      return `/assets/${old}`
    },
    /** Changes the icon, which cannot be fetched until the result is called. */
    holdIcon() {
      let release = () => {}
      wait = new Promise((resolve) => (release = resolve))
      writeFileSync(join(folder, 'icon.svg'), readFileSync(join(folder, 'icon.svg')).toString() + '\n')
      return release
    },
    async close() {
      await server.close()
      rmSync(folder, { recursive: true })
    },
  }
}
let site: Awaited<ReturnType<typeof host>> | undefined
test.afterEach(async () => {
  await site?.close()
  site = undefined
})
const lookForUpdate = (page: Page) =>
  page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update().then(() => {}, () => {}))

test('works without internet after the first visit', async ({ page, context }) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  await page.goto('/')
  await kept(page)
  await expect(page.getByText('Your newest scans will show here')).toBeVisible() // The first version does not reload the page.
  await context.setOffline(true)
  await page.goto('/#images-to-pdf')
  await page.getByLabel('Pictures to add').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample })
  await button(page, 'Make PDF').click()
  await expect(page.getByRole('heading', { name: /^PDF ready/ })).toBeVisible()
  await page.goto('/#pdf-to-images')
  await page.getByLabel('PDF to open').setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: makeTestPdf(plainPages(1)) })
  await button(page, 'Make 1 picture').click()
  await expect(page.getByRole('heading', { name: /^1 picture ready/ })).toBeVisible()
  await page.goto('/')
  await openScanner(page) // Never opened while there was internet.
  await upload(page, sample)
  await button(page, 'Clean up page').click()
  const scan = page.getByAltText('Your clean page')
  await expect(scan).toHaveAttribute('aria-busy', 'false')
  expect((await inspect(scan)).darkestCorner).toBeGreaterThan(240)
  await button(page, 'Save or share').click()
  await expect(page.getByRole('dialog')).toContainText(/PDF, \d+ KB/)
  await page.reload()
  await expect(scan).toBeVisible()
  // The kept page is as strict as the one from the server.
  const policy = await page.evaluate(async () => (await fetch('/')).headers.get('Content-Security-Policy'))
  expect(policy).toContain("default-src 'self'")
  expect(problems).toEqual([])
})

test('keeps only what is needed', async ({ page }) => {
  await page.goto('/')
  await kept(page)
  const names = await files(page)
  expect(names).toEqual(expect.arrayContaining(['/', '/vendor/opencv.wasm', '/vendor/opencv.js', '/manifest.webmanifest', '/icon.svg']))
  for (const part of ['Scanner-', 'ImagesToPdf-', 'PdfToImages-', 'pdf.worker', 'cmaps/UniJIS', 'standard_fonts/', 'openjpeg']) expect(names.filter((name) => name.includes(part)), part).not.toEqual([])
  expect(names.filter((name) => /404|_headers|sw\.js|LICENSE/.test(name))).toEqual([])
})

test('updates when asked, and keeps the scans', async ({ page, context }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
  await seed(page, { Rent: [140] })
  await expect(recent(page, 'Rent')).toBeVisible()
  const before = await files(page)

  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await page.waitForTimeout(500)
  await expect(edition(page)).toHaveCount(0) // Nothing changes until the user agrees.

  // A still newer one takes its place.
  site.publish('Version 3')
  await lookForUpdate(page)
  await page.waitForTimeout(500)
  await button(page, 'Update').click()
  await expect(edition(page)).toHaveAttribute('content', 'Version 3')
  await expect(recent(page, 'Rent')).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
  await expect.poll(async () => (await files(page)).sort()).toEqual(before.sort()) // Nothing old is left.
  await context.setOffline(true)
  await page.reload()
  await expect(edition(page)).toHaveAttribute('content', 'Version 3')
})

test('updates by itself when it is opened again', async ({ page }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  await seed(page, { Rent: [140] })
  await expect(recent(page, 'Rent')).toBeVisible()
  for (const title of ['Version 2', 'Version 3']) {
    site.publish(title)
    await lookForUpdate(page)
    await expect(notice(page)).toBeVisible()
    await page.reload()
    await expect(edition(page)).toHaveAttribute('content', title)
    await expect(recent(page, 'Rent')).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
  }
})

test('does not update while another tab uses the app', async ({ page, context }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await page.evaluate(() => Object.assign(window, { same: true }))
  const other = await context.newPage()
  await other.goto(site.address)
  await expect(notice(other)).toBeVisible()
  await page.waitForTimeout(1000)
  expect(await page.evaluate(() => 'same' in window)).toBe(true)
  await expect(edition(page)).toHaveCount(0)
})

test('starts all the same when the phone does not change to the new version', async ({ page }) => {
  await page.addInitScript(() => (ServiceWorker.prototype.postMessage = () => {}))
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await page.reload()
  await expect(notice(page)).toBeVisible()
  await page.reload()
  await expect(notice(page)).toBeVisible({ timeout: 2500 }) // Waits for it only once.
})

test('starts even if the browser never answers', async ({ page }) => {
  await page.goto('/')
  await kept(page)
  await page.addInitScript(() => (ServiceWorkerContainer.prototype.getRegistration = () => new Promise(() => {})))
  await page.reload()
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
})

test('does not reload by itself while the app is in use', async ({ page }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await page.evaluate(async () => {
    Object.assign(window, { same: true })
    const changed = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve))
    ;(await navigator.serviceWorker.getRegistration())!.waiting!.postMessage('update') // As from another tab.
    await changed
  })
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => 'same' in window)).toBe(true)
  await button(page, 'Update').click()
  await expect(edition(page)).toHaveAttribute('content', 'Version 2')
  await expect(notice(page)).toHaveCount(0)
})

test('still scans after a change of version that nobody asked for', async ({ page, context }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  const old = site.renameTools()
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await page.evaluate(async () => {
    const changed = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve))
    ;(await navigator.serviceWorker.getRegistration())!.waiting!.postMessage('update') // As from another tab.
    await changed
  })
  // Another tab with the new version leaves the old files alone.
  const other = await context.newPage()
  await other.goto(site.address)
  await expect(edition(other)).toHaveAttribute('content', 'Version 2')
  await other.waitForTimeout(500)
  expect(await files(page)).toContain(old)
  await other.close()

  await openScanner(page)
  await upload(page, sample)
  await button(page, 'Clean up page').click()
  const scan = page.getByAltText('Your clean page')
  await expect(scan).toHaveAttribute('aria-busy', 'false')
  expect((await inspect(scan)).darkestCorner).toBeGreaterThan(240)
  // Once no page needs them, they go.
  await page.reload()
  await expect(edition(page)).toHaveAttribute('content', 'Version 2')
  await expect.poll(() => files(page)).not.toContain(old)
})

test('does not use a version whose files are not all there yet', async ({ page }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2', false)
  await lookForUpdate(page)
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
})

test('updates while a still newer version is being fetched', async ({ page, context }) => {
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  const release = site.holdIcon()
  site.publish('Version 3')
  void lookForUpdate(page)
  const pages = async () => (await files(page)).filter((name) => name === '/').length
  await expect.poll(pages).toBe(3) // Every version has its own.
  await button(page, 'Update').click()
  await expect(edition(page)).toHaveAttribute('content', 'Version 2')
  await expect.poll(pages).toBe(3)
  release()
  await expect(notice(page)).toBeVisible()
  await button(page, 'Update').click()
  await expect(edition(page)).toHaveAttribute('content', 'Version 3')
  await expect.poll(pages).toBe(1)
  await context.setOffline(true)
  await page.reload()
  await expect(edition(page)).toHaveAttribute('content', 'Version 3')
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
})

test('opens even if the storage of the browser is stuck', async ({ page }) => {
  site = await host('caches.open = () => new Promise(() => {})')
  await page.goto(site.address)
  await page.evaluate(async () => {
    while (!(await navigator.serviceWorker.getRegistration())?.active) await new Promise((resolve) => setTimeout(resolve, 50))
  })
  await page.reload()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
})

test('puts back a file that went missing', async ({ page, context }) => {
  await page.goto('/')
  await kept(page)
  await page.evaluate(async () => {
    const cache = await caches.open('doctools-files')
    for (const { url } of await cache.keys()) if (new URL(url).pathname === '/') await cache.delete(url)
  })
  await page.reload()
  expect(await files(page)).toContain('/')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
})

test('finishes the page it is working on before updating', async ({ page }) => {
  // Holds the change to the new version, which can otherwise be over before anything is checked.
  await page.addInitScript(() => {
    const send = ServiceWorker.prototype.postMessage as (this: ServiceWorker, message: unknown) => void
    ServiceWorker.prototype.postMessage = function (message: unknown) {
      if (message === 'update') Object.assign(window, { release: () => send.call(this, message) })
    }
  })
  site = await host()
  await page.goto(site.address)
  await kept(page)
  site.publish('Version 2')
  await lookForUpdate(page)
  await expect(notice(page)).toBeVisible()
  await openScanner(page)
  const photo = { name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample }
  await page.getByLabel('Photos to scan').setInputFiles([photo, photo, photo])
  await expect(page.getByText('3 pages')).toBeVisible()
  await button(page, 'Back').click()
  await button(page, 'Back to all tools').click()
  await button(page, 'Update').click()
  await expect(page.getByRole('status')).toHaveText('Updating…')
  // Nothing can be started that the reload would interrupt, wherever the user goes.
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await page.goForward()
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await page.waitForFunction(() => 'release' in window, undefined, { timeout: 25_000 })
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await expect(edition(page)).toHaveAttribute('content', 'Version 2')
  await button(page, /3 pages/).click()
  await expect(page.locator('.sheet img')).toHaveCount(3, { timeout: 40_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('can be installed, or not', async ({ page, request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  for (const { src, sizes } of manifest.icons) {
    const image = await (await request.get(src)).body()
    expect(`${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`).toBe(sizes)
  }
  /** What Chrome does when it finds that the app can be installed. */
  const offer = () =>
    page.evaluate(() => {
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => void Object.assign(window, { prompted: navigator.userActivation.isActive }),
      })
      dispatchEvent(event)
      return event.defaultPrevented
    })
  await page.goto('/')
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0)
  expect(await offer()).toBe(true)
  await page.setViewportSize({ width: 360, height: 640 })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s6-install.png` })
  await page.getByRole('button', { name: 'Install', exact: true }).click()
  expect(await page.evaluate(() => (window as unknown as { prompted: boolean }).prompted)).toBe(true)
  await expect(page.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0)

  await offer()
  await button(page, 'Not now').click()
  await page.reload()
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
  await offer()
  await expect(page.getByRole('button', { name: 'Install', exact: true })).toHaveCount(0) // Asked once is enough.

  // The menu still has it.
  await button(page, 'More').click()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s7-menu.png` })
  await button(page, 'Install app').click()
  expect(await page.evaluate(() => (window as unknown as { prompted: boolean }).prompted)).toBe(true)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => dispatchEvent(new Event('appinstalled')))
  await expect(button(page, 'More')).toHaveCount(0)
})

test('explains how to install when the browser does not offer it', async ({ page }, { project }) => {
  await page.goto('/')
  await button(page, 'More').click()
  await button(page, 'Close').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'More').click()
  await page.mouse.click(20, 400) // Beside the menu.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'More').click()
  await button(page, 'Install app').click()
  const steps = page.getByRole('dialog', { name: 'Install DocTools' })
  await expect(steps).toContainText(project.name === 'android' ? 'Install app' : 'Share button')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s7-steps-${project.name}.png` })
  await button(page, 'Close').click()
  await expect(steps).toHaveCount(0)
  // Only the home screen has the menu.
  await openScanner(page)
  await expect(page.getByText('Scan your first page')).toBeVisible()
  await expect(button(page, 'More')).toHaveCount(0)
})

test.describe('in Chrome on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1' })

  test('says where Chrome has its Share button', async ({ page }) => {
    await page.goto('/')
    await button(page, 'More').click()
    await button(page, 'Install app').click()
    const steps = page.getByRole('dialog', { name: 'Install DocTools' })
    await expect(steps).toContainText('at the end of the address bar')
    await expect(steps).toContainText('starts empty')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s7-chrome-ios.png` })
  })
})

test('does not offer to install the installed app', async ({ page }) => {
  await page.addInitScript(() => {
    const ask = window.matchMedia.bind(window)
    window.matchMedia = (query) => (query === '(display-mode: standalone)' ? ({ matches: true } as MediaQueryList) : ask(query))
  })
  await page.goto('/')
  await expect(page.getByText('Your newest scans will show here')).toBeVisible()
  await expect(button(page, 'More')).toHaveCount(0)
})
