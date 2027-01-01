import { expect, test, type Page } from '../support/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readJpeg } from '../../src/files/pdf'
import { download, sample, seed } from '../support/scan'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const option = (page: Page, name: string) => page.getByRole('radio', { name })
const dialog = (page: Page) => page.getByRole('dialog', { name: /^Save or share/ })
const share = (page: Page) => dialog(page).getByRole('button', { name: 'Share' })

/** The size of each page of a PDF, in points. */
async function pdfPages(content: Buffer) {
  const document = await getDocument({ data: new Uint8Array(content), stopAtErrors: true }).promise
  const sizes: number[][] = []
  for (let i = 1; i <= document.numPages; i += 1) sizes.push((await document.getPage(i)).view.slice(2).map(Math.round))
  await document.loadingTask.destroy()
  return sizes
}

/** Stands in for the phone's list of apps, and notes what it was given. */
const fakeSharing = (page: Page) =>
  page.addInitScript(() => {
    const shared: { names: string[]; active: boolean }[] = []
    Object.assign(window, { shared, refuse: '' })
    Object.assign(navigator, {
      canShare: () => true,
      share: async ({ files }: { files: File[] }) => {
        shared.push({ names: files.map(({ name }) => name), active: navigator.userActivation.isActive })
        const { refuse } = window as unknown as { refuse: string }
        if (refuse) throw new DOMException('', refuse)
      },
    })
  })
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: unknown }).shared)
const refuse = (page: Page, name: string) => page.evaluate((name) => void Object.assign(window, { refuse: name }), name)

async function start(page: Page) {
  await page.goto('/#scan')
  await expect(page.getByText('Scan your first page')).toBeVisible() // Storage exists from here on.
}

test('saves a scan as a PDF, on the chosen paper', async ({ page }) => {
  await start(page)
  await seed(page, { Rent: [140, 60, 200] })
  await button(page, /^Rent/).click()
  await button(page, 'Save or share').click()
  await expect(dialog(page)).toContainText(/PDF, 3 pages, \d+ KB\./)
  const a4 = await download(page)
  expect(a4.name).toBe('Rent.pdf')
  expect(await pdfPages(a4.content)).toEqual([[595, 842], [842, 595], [595, 842]])
  await option(page, 'Letter').check()
  expect((await pdfPages((await download(page)).content))[0]).toEqual([612, 792])
  await option(page, 'Fit to page').check()
  expect((await pdfPages((await download(page)).content))[2]).toEqual([421, 842])

  // The choice is still there the next time.
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await button(page, 'Save or share').click()
  await expect(option(page, 'Fit to page')).toBeChecked()
})

test('saves all pages as pictures in a zip', async ({ page }) => {
  await start(page)
  await seed(page, { Rent: [140, 60] })
  await button(page, /^Rent/).click()
  await button(page, 'Save or share').click()
  await option(page, 'JPG').check()
  await expect(option(page, 'A4')).toHaveCount(0)
  await expect(dialog(page)).toContainText('ZIP with 2 JPGs')
  const { name, content } = await download(page)
  expect(name).toBe('Rent.zip')
  expect(content.includes('Rent - 01.jpg') && content.includes('Rent - 02.jpg')).toBe(true)
})

test('saves pages as PNG', async ({ page }) => {
  await start(page)
  await page.getByLabel('Photos to scan').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample })
  await button(page, 'Clean up page').click()
  await button(page, 'Save or share').click()
  await option(page, 'PNG').check()
  await expect(option(page, 'A4')).toHaveCount(0)
  await expect(dialog(page)).toContainText(/PNG, [\d.]+ [KM]B\./)
  const { name, content } = await download(page)
  expect(name).toMatch(/\.png$/)
  expect(content.subarray(0, 8).toString('latin1')).toBe('\x89PNG\r\n\x1a\n')
  // As many pixels as the JPG has.
  await option(page, 'JPG').check()
  const { width, height } = readJpeg(new Uint8Array((await download(page)).content))
  expect([content.readUInt32BE(16), content.readUInt32BE(20)]).toEqual([width, height])
})

test('makes a smaller PNG of a large page', async ({ page }) => {
  await start(page)
  await seed(page, { Long: [3000] })
  await button(page, /^Long/).click()
  await button(page, 'Save or share').click()
  await option(page, 'PNG').check()
  const height = async () => (await download(page)).content.readUInt32BE(20)
  expect(await height()).toBe(3000)
  await option(page, 'Smaller file').check()
  expect(await height()).toBe(2000)
})

test('saves all pages as PNG in a zip, and as one Word document', async ({ page }) => {
  await fakeSharing(page)
  await start(page)
  await seed(page, { Rent: [140, 60] })
  await button(page, /^Rent/).click()
  await button(page, 'Save or share').click()
  await option(page, 'PNG').check()
  await expect(dialog(page)).toContainText('ZIP with 2 PNGs')
  const zip = await download(page)
  expect(zip.name).toBe('Rent.zip')
  expect(zip.content.includes('Rent - 01.png') && zip.content.includes('Rent - 02.png')).toBe(true)

  await option(page, 'Word').check()
  await expect(option(page, 'A4')).toBeChecked()
  await expect(dialog(page)).toContainText(/Word, 2 pages, \d+ KB\./)
  const word = await download(page)
  expect(word.name).toBe('Rent.docx')
  expect(word.content.includes('word/media/page2.jpg')).toBe(true)
  await share(page).click()
  expect(await shared(page)).toEqual([{ names: ['Rent.docx'], active: true }])

  // Chrome shares pictures and PDFs, but no Word files.
  await page.evaluate(() => Object.assign(navigator, { canShare: ({ files }: { files: File[] }) => !files[0]!.name.endsWith('.docx') }))
  await option(page, 'Letter').check()
  await expect(dialog(page)).toContainText('This browser cannot share Word files. Save it')
  await expect(share(page)).toHaveCount(0)
  await option(page, 'PDF').check()
  await expect(share(page)).toBeVisible()
})

test('makes a smaller file of a real page', async ({ page }) => {
  await start(page)
  await page.getByLabel('Photos to scan').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample })
  await button(page, 'Clean up page').click()
  await button(page, 'Save or share').click()
  const sharp = await download(page)
  await option(page, 'Smaller file').check()
  const small = await download(page)
  expect(small.content.length).toBeLessThan(sharp.content.length * 0.8)
  expect(await pdfPages(small.content)).toEqual([[595, 842]])
})

test('leaves out pages that are not ready, and adds them once they are', async ({ page }) => {
  await start(page)
  await seed(page, { Rent: [140] })
  await button(page, /^Rent/).click()
  await page.route('**/vendor/opencv.wasm', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000))
    await route.continue()
  })
  const photo = { name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample }
  await page.getByLabel('Photos to scan').setInputFiles([photo, photo])
  await expect(page.getByText('3 pages')).toBeVisible()
  await button(page, 'Save or share').click()
  await expect(dialog(page)).toContainText('2 pages are not ready yet and will be left out.')
  expect(await pdfPages((await download(page)).content)).toHaveLength(1)
  await expect(dialog(page)).toContainText('PDF, 3 pages', { timeout: 40_000 })
  await expect(dialog(page)).not.toContainText('left out')
  expect(await pdfPages((await download(page)).content)).toHaveLength(3)
})

test('makes nothing twice while pages are being cleaned up in the background', async ({ page }) => {
  await start(page)
  await seed(page, { Rent: [140] })
  const photo = { name: 'a.jpg', mimeType: 'image/jpeg', buffer: sample }
  await page.route('**/vendor/opencv.wasm', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.continue()
  })
  await page.getByLabel('Photos to scan').setInputFiles([photo, photo, photo, photo, photo])
  await expect(page.getByText('5 pages')).toBeVisible()
  await page.evaluate(() => {
    const count = { copies: 0, files: 0 }
    const convert = OffscreenCanvas.prototype.convertToBlob
    const create = URL.createObjectURL
    OffscreenCanvas.prototype.convertToBlob = function (options) {
      if (options?.quality === 0.75) count.copies += 1
      return convert.call(this, options)
    }
    URL.createObjectURL = (source) => {
      if (source instanceof File) count.files += 1
      return create(source)
    }
    Object.assign(window, { count })
  })
  const count = () => page.evaluate(() => (window as unknown as { count: { copies: number; files: number } }).count)

  // Another scan is not affected at all.
  await button(page, 'Back').click()
  await button(page, /^Rent/).click()
  await button(page, 'Save or share').click()
  await expect(dialog(page)).toContainText('PDF, 2 KB.')
  await expect.poll(async () => (await count()).files).toBe(1)
  await page.waitForTimeout(5000)
  expect((await count()).files).toBe(1)
  await page.keyboard.press('Escape')
  await button(page, 'Back').click()

  // In the scan itself, each page is made smaller once.
  await button(page, /^Scan \d{4}/).click()
  await button(page, 'Save or share').click()
  await option(page, 'Smaller file').check()
  await expect(dialog(page)).toContainText('PDF, 5 pages', { timeout: 40_000 })
  await expect.poll(async () => (await count()).copies, { timeout: 40_000 }).toBe(5)
  await page.waitForTimeout(1000)
  expect((await count()).copies).toBe(5)
})

test('shares right after the tap, and explains when that fails', async ({ page }) => {
  await fakeSharing(page)
  await start(page)
  await seed(page, { Rent: [140, 60], Long: Array(11).fill(100) })
  await button(page, /^Rent/).click()
  await button(page, 'Save or share').click()
  await share(page).click()
  await option(page, 'JPG').check()
  await share(page).click()
  expect(await shared(page)).toEqual([
    { names: ['Rent.pdf'], active: true },
    { names: ['Rent - 01.jpg', 'Rent - 02.jpg'], active: true },
  ])
  await refuse(page, 'AbortError') // The user closed the list of apps.
  await share(page).click()
  await expect(dialog(page)).toContainText('ZIP with 2 JPGs')
  await refuse(page, 'NotAllowedError')
  await share(page).click()
  await expect(dialog(page)).toContainText('Your device did not share this. Save it instead')

  await page.keyboard.press('Escape')
  await button(page, 'Back').click()
  await button(page, /^Long/).click()
  await button(page, 'Save or share').click()
  await expect(dialog(page)).toContainText('too many pictures to share at once')
  await expect(dialog(page).getByRole('button')).toHaveText(['Close'])
  await option(page, 'PDF').check()
  await expect(share(page)).toBeVisible()
})

test('fits a small phone, also on its side', async ({ page }) => {
  await fakeSharing(page)
  await start(page)
  await seed(page, { Rent: [140, 60] })
  await button(page, /^Rent/).click()
  for (const size of [{ width: 360, height: 640 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(size)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await expect(button(page, 'Save or share')).toBeInViewport({ ratio: 1 })
    await button(page, 'Save or share').click()
    const save = page.getByRole('link', { name: 'Save' })
    await expect(save).toHaveAttribute('href', /^blob:/)
    await save.scrollIntoViewIfNeeded()
    await expect(save).toBeInViewport({ ratio: 1 })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s5-${size.width}.png` })
    await page.keyboard.press('Escape')
  }
})
