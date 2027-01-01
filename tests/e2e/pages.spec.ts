import { expect, test, type Page } from '@playwright/test'
import { download, inspect, sample, seed, upload } from '../support/scan'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const tiles = (page: Page) => page.getByRole('listitem')
const status = (page: Page) => page.getByRole('status')
const scan = (page: Page) => page.getByAltText('Your clean page')

/** The heights of the pages on screen, in order. Undefined for one that is just being replaced, so poll this. */
const heights = (page: Page) =>
  page.locator('.sheet img').evaluateAll((all) =>
    Promise.all((all as HTMLImageElement[]).map((image) => image.decode().then(() => image.naturalHeight, () => undefined))),
  )

test.beforeEach(async ({ page }) => {
  await page.goto('/#scan')
  await expect(page.getByText('Scan your first page')).toBeVisible() // Storage exists from here on.
})

test('adds a page to a scan, and opens each page', async ({ page }) => {
  await seed(page, { Rent: [50] })
  await button(page, /^Rent/).click()
  await expect(page.getByText('1 page')).toBeVisible()
  await upload(page, sample)
  await button(page, 'Clean up page').click()
  await expect(scan(page)).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('heading', { name: 'Rent, page 2 of 2' })).toBeVisible()
  await button(page, 'Save or share').click()
  await page.getByRole('radio', { name: 'JPG' }).check()
  expect((await download(page)).name).toBe('Rent - 02.jpg')
  await button(page, 'Close').click()

  await button(page, 'Back').click()
  await expect(tiles(page)).toHaveCount(2)
  await button(page, 'Page 1').click()
  await expect(page.getByRole('heading', { name: 'Rent, page 1 of 2' })).toBeVisible()
  expect((await inspect(scan(page))).height).toBe(50)
  await page.goBack()
  await page.goBack()
  await expect(button(page, /^Rent.*2 pages/)).toBeVisible()
})

/** A photo without any page in it. */
const blank = (page: Page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 800)
    const context = canvas.getContext('2d')!
    context.fillStyle = '#888'
    context.fillRect(0, 0, 600, 800)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  }).then((bytes) => Buffer.from(bytes))

const choose = (page: Page, files: Record<string, Buffer>) =>
  page.getByLabel('Photos to scan').setInputFiles(Object.entries(files).map(([name, buffer]) => ({ name, mimeType: 'image/jpeg', buffer })))

test('picks several photos at once, and asks to check a doubtful one', async ({ page }) => {
  await choose(page, { 'a.jpg': sample, 'broken.jpg': Buffer.from('nothing'), 'b.jpg': await blank(page) })
  await expect(page.getByRole('alert')).toContainText('1 of your 3 photos could not be used. broken.jpg: This file could not be opened')
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByText('2 pages', { exact: true })).toBeVisible({ timeout: 40_000 })
  await expect(tiles(page).nth(0)).not.toContainText('Check edges')
  await expect(tiles(page).nth(1)).toContainText('Check edges')
  await button(page, /^Page 2/).click()
  await expect(status(page)).toContainText('Is the whole page there?')
  await page.goBack()
  await expect(tiles(page).nth(1)).toBeVisible()
  await expect(page.getByText('Check edges')).toHaveCount(0)

  await choose(page, { 'c.jpg': sample, 'd.jpg': sample })
  await expect(page.getByText('4 pages', { exact: true })).toBeVisible({ timeout: 40_000 })
  await page.goBack()
  await expect(tiles(page)).toHaveCount(1)
})

test('says so when waiting pages cannot be cleaned up, and goes on later', async ({ page }) => {
  await page.route('**/vendor/opencv.wasm', (route) => route.fulfill({ status: 503 }))
  await choose(page, { 'a.jpg': sample, 'b.jpg': sample })
  await expect(page.getByRole('alert')).toContainText('Some pages are not cleaned up yet. Could not load the image tools (503)')
  await page.unroute('**/vendor/opencv.wasm')
  await button(page, 'Dismiss').click()
  await button(page, /^Page 1/).click() // Starts it again.
  await expect(status(page)).toContainText('still being cleaned up')
  await expect(page.getByText('2 pages', { exact: true })).toBeVisible({ timeout: 40_000 })
  await button(page, 'Back').click()
  await expect(button(page, /^Scan \d{4}/)).not.toContainText(/Cleaning|Not finished/, { timeout: 40_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('deletes a scan whose pages are still being cleaned up', async ({ page }) => {
  await choose(page, { 'a.jpg': sample, 'b.jpg': sample, 'c.jpg': sample })
  await button(page, 'Delete scan').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete scan' }).click()
  await expect(page.getByText('Scan your first page')).toBeVisible()
  await page.waitForTimeout(5000)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(tiles(page)).toHaveCount(0)
})

test('discarding an added photo keeps the rest of the scan', async ({ page }) => {
  await seed(page, { Rent: [50, 60] })
  await button(page, /^Rent/).click()
  await upload(page, sample)
  await button(page, 'Discard').click()
  await expect.poll(() => heights(page)).toEqual([50, 60])
  await page.reload()
  await expect.poll(() => heights(page)).toEqual([50, 60])
})

test('puts pages in another order, which lasts', async ({ page }) => {
  await seed(page, { Rent: [50, 60, 70] })
  await button(page, /^Rent/).click()
  await expect(button(page, 'Move page 1 later')).toHaveCount(0)
  await button(page, 'Edit pages').click()
  await button(page, 'Move page 3 earlier').click()
  await expect.poll(() => heights(page)).toEqual([50, 70, 60])
  await expect(status(page)).toHaveText('Page 3 is now page 2 of 3.')

  // The button moves along with its page, so it can be pressed again.
  await expect(button(page, 'Move page 2 earlier')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => heights(page)).toEqual([70, 50, 60])
  await expect(button(page, 'Move page 1 earlier')).toHaveAttribute('aria-disabled', 'true')
  await button(page, 'Move page 1 earlier').click({ force: true })
  await page.reload()
  await expect.poll(() => heights(page)).toEqual([70, 50, 60])
})

test('asks before deleting a page, and deletes only that one', async ({ page }) => {
  await seed(page, { Rent: [50, 60, 70], Other: [80] })
  await button(page, /^Rent/).click()
  await button(page, 'Edit pages').click()
  await button(page, 'Delete page 2').click()
  await expect(page.getByRole('dialog', { name: 'Delete page 2?' })).toBeVisible()
  await button(page, 'Keep it').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'Delete page 2').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => heights(page)).toEqual([50, 60, 70])

  await button(page, 'Delete page 2').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click()
  await expect.poll(() => heights(page)).toEqual([50, 70])

  // The same from the page itself.
  await button(page, /^Page 1/).click()
  await button(page, 'Delete page').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).click()
  await expect(status(page)).toHaveText('Page deleted.')
  await expect.poll(() => heights(page)).toEqual([70])
  await page.goBack()
  await expect(tiles(page)).toHaveCount(2)
})

test('keeps keyboard users in place while pages are deleted, and says what happened', async ({ page }) => {
  await seed(page, { Rent: [50, 60, 70, 80] })
  await button(page, /^Rent/).click()
  await button(page, 'Edit pages').click()
  const remove = async (number: number) => {
    await button(page, `Delete page ${number}`).press('Enter')
    await page.getByRole('dialog').getByRole('button', { name: 'Delete page' }).press('Enter')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await remove(2)
  await expect(status(page)).toHaveText('Page 2 deleted, 3 left.')
  await expect(button(page, /^Page 2/)).toBeFocused()
  await remove(2)
  await expect(status(page)).toHaveText('Page 2 deleted, 2 left.')
  await expect(button(page, /^Page 2/)).toBeFocused()
  await remove(2) // The last one: carry on with the page before it.
  await expect(button(page, /^Page 1/)).toBeFocused()
  await expect.poll(() => heights(page)).toEqual([50])
})

test('counts both taps of a double tap on a move button', async ({ page }) => {
  await seed(page, { Rent: [50, 60, 70, 80] })
  await button(page, /^Rent/).click()
  await button(page, 'Edit pages').click()
  await button(page, 'Move page 1 later').evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })
  await expect(status(page)).toHaveText('Page 1 is now page 3 of 4.')
  await expect.poll(() => heights(page)).toEqual([60, 70, 50, 80])
})

test('deletes a scan with its last page, or as a whole, and returns home', async ({ page }) => {
  await seed(page, { Rent: [50], Other: [60, 70], Kept: [80] })
  await button(page, /^Rent/).click()
  await button(page, /^Page 1/).click()
  await button(page, 'Delete page').click()
  await expect(page.getByRole('dialog', { name: 'Delete this scan?' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete scan' }).click()
  await expect(status(page)).toHaveText('Scan deleted.')
  await expect(page.getByRole('heading', { name: 'Your scans' })).toBeVisible()
  await expect(tiles(page)).toHaveCount(2)

  await button(page, /^Other/).click()
  await button(page, 'Delete scan').click()
  await expect(page.getByRole('dialog')).toContainText('2 pages')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete scan' }).click()
  await expect(tiles(page)).toHaveCount(1)

  // Nothing is left to go forward to.
  await page.goForward()
  await expect(status(page)).toContainText('no longer on this device')
  await expect(button(page, /^Kept/)).toBeVisible()
})

test('says nothing about a change to a page that was deleted right after it', async ({ page }) => {
  await upload(page, sample)
  await button(page, 'Clean up page').click()
  await expect(scan(page)).toBeVisible()
  await page.reload() // So that the next change takes a while.
  await expect(scan(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Rotate').click()
  await button(page, 'Delete page').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete scan' }).click()
  await expect(page.getByText('Scan your first page')).toBeVisible()
  await page.waitForTimeout(4000)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(tiles(page)).toHaveCount(0)
})

test('renames a scan and finds it by name', async ({ page }) => {
  await seed(page, { Rent: [50], Other: [60] })
  await button(page, /^Other/).click()
  await button(page, 'Rename').click()
  const field = page.getByRole('textbox', { name: 'Name' })
  await expect(field).toHaveValue('Other')
  await field.fill('Résumé <b>2026</b>')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Résumé <b>2026</b>' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'Rename').click()
  await field.fill('   ')
  await button(page, 'Save name').click()
  await expect(page.getByRole('dialog')).toBeVisible() // An empty name is not accepted.
  await field.fill('Something else')
  await button(page, 'Cancel').click()
  await expect(page.getByRole('heading', { name: 'Résumé <b>2026</b>' })).toBeVisible()

  await button(page, 'Back').click()
  const search = page.getByRole('searchbox', { name: 'Search your scans' })
  await search.fill('resume')
  await expect(tiles(page)).toHaveCount(1)
  await button(page, /^Résumé/).click()
  await page.goBack()
  await expect(search).toHaveValue('resume') // Still there after looking at a scan.
  await search.fill('nothing like it')
  await expect(page.getByText('No scan has that name.')).toBeVisible()
  await search.fill('')
  await expect(tiles(page)).toHaveCount(2)
})

test('fits a small phone, with long names too', async ({ page }) => {
  await seed(page, { ['A long name '.repeat(8) + 'x'.repeat(40)]: [130, 70, 130] })
  await page.setViewportSize({ width: 360, height: 640 })
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBeLessThanOrEqual(0)
  await tiles(page).getByRole('button').click()
  await button(page, 'Edit pages').click()
  expect(await overflow()).toBeLessThanOrEqual(0)
  for (const name of ['Back', 'Rename', 'Delete scan', 'Use camera']) await expect(button(page, name)).toBeInViewport({ ratio: 1 })
  await button(page, 'Delete scan').click()
  const box = (await page.getByRole('dialog').boundingBox())!
  expect(box.y).toBeGreaterThan(100) // In the middle of the screen.
  expect(box.y + box.height).toBeLessThan(540)
})
