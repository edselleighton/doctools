import { expect, test, type Page } from '@playwright/test'
import { sample, seed } from '../support/scan'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name })
const scans = (page: Page) => page.locator('.recent a')

test('loads the code of a tool only when it is opened', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))
  const opened = (name: string) => asked.some((url) => url.includes(`/assets/${name}-`))
  await page.goto('/', { waitUntil: 'networkidle' })
  for (const name of ['Scanner', 'ImagesToPdf', 'PdfToImages']) expect(opened(name), name).toBe(false)
  await page.getByRole('link', { name: /^Images to PDF/ }).click()
  await expect(button(page, 'Add pictures')).toBeVisible()
  expect(['Scanner', 'ImagesToPdf', 'PdfToImages'].map(opened)).toEqual([false, true, false])
})

test('shows the six newest scans, and opens one with Home one step back', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Your newest scans will show here.')).toBeVisible()
  await seed(page, Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`Scan ${i + 1}`, [150]])))
  await expect(scans(page)).toHaveText([1, 2, 3, 4, 5, 6].map((i) => `Scan ${i}`))
  await scans(page).nth(1).click()
  await expect(page.locator('.scanner .document')).toBeVisible()
  await page.goBack()
  await expect(title(page, 'DocTools')).toBeVisible()
  await expect(scans(page).nth(1)).toBeFocused()

  // The same with the scanner's own button: first to its list, then Home.
  await page.goForward()
  await expect(page.locator('.scanner .document')).toBeVisible()
  await page.reload()
  await expect(page.locator('.scanner .document')).toBeVisible()
  await page.goBack()
  await expect(scans(page)).toHaveCount(6)
})

test('goes back Home from a tool, also when that was opened by its address', async ({ page }) => {
  await page.goto('/#pdf-to-images')
  await button(page, 'Back to all tools').click()
  await expect(title(page, 'DocTools')).toBeVisible()
  await page.getByRole('link', { name: /^Scan document/ }).click()
  await expect(title(page, 'Scan document')).toBeVisible()
  await button(page, 'Back to all tools').click()
  await expect(title(page, 'DocTools')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Scan document/ })).toBeFocused()
})

test('keeps the styles of the scanner and the other tools apart', async ({ page }) => {
  const style = () =>
    page.evaluate(() => {
      const { backgroundColor, minHeight, borderRadius } = getComputedStyle(document.querySelector('.shell .card, .shell .drop')!)
      return { backgroundColor, minHeight, borderRadius, body: getComputedStyle(document.documentElement).backgroundColor, width: document.documentElement.scrollWidth }
    })
  for (const theme of ['light', 'dark']) {
    await page.goto('/')
    await page.evaluate((theme) => (document.documentElement.dataset.theme = theme), theme)
    const before = await style()
    await page.getByRole('link', { name: /^Scan document/ }).click()
    await expect(page.getByText('Scan your first page')).toBeVisible()
    await page.goBack()
    await expect(title(page, 'DocTools')).toBeVisible()
    expect(await style(), theme).toEqual(before)
  }
})

test('still shows what could not be saved after leaving the scanner', async ({ page }) => {
  await page.route('**/vendor/opencv.wasm', (route) => route.abort())
  await page.goto('/#scan')
  await page.getByLabel('Photos to scan').setInputFiles(['a.jpg', 'b.jpg'].map((name) => ({ name, mimeType: 'image/jpeg', buffer: sample })))
  const problem = page.getByRole('alert').filter({ hasText: 'Some pages are not cleaned up yet.' })
  await expect(problem).toBeVisible({ timeout: 40_000 })
  await page.evaluate(() => (location.hash = ''))
  await expect(title(page, 'DocTools')).toBeVisible()
  await expect(problem).toBeVisible()
  await page.getByRole('link', { name: /^Images to PDF/ }).click()
  await expect(button(page, 'Add pictures')).toBeVisible()
  await expect(problem).toBeVisible()
  await button(page, 'Dismiss').click()
  await expect(problem).toHaveCount(0)
})

test('says so when a tool cannot be loaded, and can try again', async ({ page }) => {
  await page.route('**/assets/ImagesToPdf-*.js', (route) => route.abort())
  await page.goto('/')
  await page.getByRole('link', { name: /^Images to PDF/ }).click()
  await expect(page.getByRole('alert')).toHaveText(/^This tool could not be opened/)
  await button(page, 'Back to all tools').click()
  await expect(title(page, 'DocTools')).toBeVisible()
  await page.getByRole('link', { name: /^PDF to images/ }).click()
  await expect(button(page, 'Choose PDF')).toBeVisible()
  await page.goBack()
  await page.getByRole('link', { name: /^Images to PDF/ }).click()
  await page.unroute('**/assets/ImagesToPdf-*.js')
  await button(page, 'Try again').click()
  await expect(button(page, 'Add pictures')).toBeVisible()
})
