import { expect, test, type Page } from '@playwright/test'
import { look, save, unzip, watchErrors } from '../support/files'
import { japanese, makeTestPdf, plainPages } from '../support/pdf'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const open = (page: Page, buffer: Buffer, name = 'Report.pdf') => page.getByLabel('PDF to open').setInputFiles({ name, mimeType: 'application/pdf', buffer })
const ready = (page: Page, text: RegExp) => expect(page.getByRole('heading', { name: text })).toBeVisible({ timeout: 80_000 })
const pick = (page: Page, name: string) => page.locator('label').filter({ hasText: new RegExp(`^${name}$`) }).click()

let errors: string[]
test.beforeEach(async ({ page }) => {
  errors = watchErrors(page)
  await page.goto('/#pdf-to-images')
})

test('makes one zip with a picture of each page, at the size asked for', async ({ page }) => {
  await open(page, makeTestPdf(plainPages(3)))
  await expect(page.getByText('3 pages', { exact: true })).toBeVisible()
  await button(page, 'Make 3 pictures').click()
  await ready(page, /^3 pictures ready/)
  const { name, bytes } = await save(page)
  expect(name).toBe('Report.zip')
  const files = unzip(bytes)
  expect([...files.keys()]).toEqual(['Report - 01.jpg', 'Report - 02.jpg', 'Report - 03.jpg'])
  for (const picture of files.values()) {
    const { width, height, ink } = await look(page, picture)
    expect([width, height]).toEqual([750, 1500])
    expect(ink).toBeGreaterThan(0.005) // The number is there, in a font that is not in the file.
  }
  expect(files.get('Report - 01.jpg')).not.toEqual(files.get('Report - 02.jpg'))
  expect(errors).toEqual([])
})

test('saves chosen pages, as sharp PNG', async ({ page }) => {
  await open(page, makeTestPdf(plainPages(5)))
  await pick(page, 'Choose pages')
  await button(page, 'Make pictures').click()
  await expect(page.getByRole('status').filter({ hasText: 'Type the pages' })).toBeVisible()

  const pages = page.getByRole('textbox', { name: 'Pages' })
  await pages.fill('2-3, 9')
  await expect(page.getByText('There is no page 9. This PDF has pages 1 to 5.')).toBeVisible()
  await expect(button(page, 'Make pictures')).toBeVisible()
  await pages.fill('2-3, 5')
  await expect(page.getByRole('checkbox', { name: 'Page 3' })).toBeChecked()
  // The boxes change the text.
  for (const number of ['2', '3']) await page.locator('.pick label').filter({ hasText: number }).click()
  await expect(pages).toHaveValue('5')

  await pick(page, 'PNG')
  await pick(page, 'Sharp')
  await button(page, 'Make 1 picture').click()
  await ready(page, /^1 picture ready/)
  const { name, bytes } = await save(page)
  expect(name).toBe('Report - 05.png')
  expect(bytes.toString('latin1', 1, 4)).toBe('PNG')
  expect(await look(page, bytes)).toMatchObject({ width: 1500, height: 3000 })

  // What was made no longer fits other choices.
  await pick(page, 'JPG')
  await expect(page.getByRole('link', { name: 'Save' })).toHaveCount(0)
})

test('draws Japanese text in a font that is not in the file', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))
  await open(page, makeTestPdf([{ width: 360, height: 360, draw: 'BT /F1 100 Tf 20 150 Td <65E5672C8A9E> Tj ET' }], { font: japanese }))
  await button(page, 'Make 1 picture').click()
  await ready(page, /^1 picture ready/)
  expect((await look(page, (await save(page)).bytes)).ink).toBeGreaterThan(0.01)
  expect(asked.some((url) => url.includes('/vendor/pdfjs/cmaps/UniJIS-UTF16-H'))).toBe(true)
  expect(errors).toEqual([])
})

test('explains locked and damaged files, and takes another one after that', async ({ page }) => {
  await open(page, makeTestPdf(plainPages(1), { locked: true }))
  await expect(page.getByText(/^This PDF is locked with a password/)).toBeVisible()
  await open(page, Buffer.from('This is not a PDF at all.'))
  await expect(page.getByText(/^This file could not be opened as a PDF/)).toBeVisible()
  await open(page, makeTestPdf(plainPages(1)))
  await expect(page.getByText('1 page', { exact: true })).toBeVisible()
  await expect(button(page, 'Make 1 picture')).toBeVisible()
})

test('makes very large pages a little smaller, and says so', async ({ page }) => {
  await open(page, makeTestPdf([{ width: 3000, height: 3000 }]))
  await button(page, 'Make 1 picture').click()
  await ready(page, /^1 picture ready/)
  await expect(page.getByText(/^1 very large page was made a little smaller/)).toBeVisible()
  expect(await look(page, (await save(page)).bytes)).toMatchObject({ width: 4000, height: 4000 })
})

test('works through 300 pages, also while another tool is open', async ({ page }) => {
  test.setTimeout(300_000)
  await open(page, makeTestPdf(plainPages(300)), 'Long.pdf')
  await button(page, 'Make 300 pictures').click()
  await expect(page.getByText(/^[1-9]\d* of 300 pages done/)).toBeVisible()
  await button(page, 'Back to all tools').click()
  await page.getByRole('link', { name: /^PDF to images/ }).click()
  await expect(page.getByRole('heading', { name: /^300 pictures ready/ })).toBeVisible({ timeout: 280_000 })
  const files = unzip((await save(page)).bytes)
  expect(files.size).toBe(300)
  expect((await look(page, files.get('Long - 300.jpg')!)).ink).toBeGreaterThan(0.005)
})

test('can be cancelled', async ({ page }) => {
  await open(page, makeTestPdf(plainPages(300)))
  await button(page, 'Make 300 pictures').click()
  await expect(page.getByText(/^[1-9]\d* of 300 pages done/)).toBeVisible()
  await button(page, 'Cancel').click()
  await expect(button(page, 'Make 300 pictures')).toBeVisible()
})

test('hands over a very large job in parts', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('part-bytes', '1'))
  await open(page, makeTestPdf(plainPages(2)))
  await button(page, 'Make 2 pictures').click()
  await ready(page, /^1 picture ready/)
  const next = button(page, 'Make the next pictures')
  await expect(next).toHaveAttribute('aria-disabled', 'true')
  expect((await save(page)).name).toBe('Report - 01.jpg')
  await next.click()
  await expect(next).toHaveCount(0)
  await ready(page, /^1 picture ready/)
  expect((await save(page)).name).toBe('Report - 02.jpg')
})
