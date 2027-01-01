import { expect, test, type Page } from '@playwright/test'
import { paint, save, watchErrors } from '../support/files'
import { sample } from '../support/scan'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const names = (page: Page) => page.locator('.order .name')
const add = (page: Page, files: { name: string; buffer: Buffer; mimeType?: string }[]) =>
  page.getByLabel('Pictures to add').setInputFiles(files.map((file) => ({ mimeType: 'image/jpeg', ...file })))

/** The sheets of a PDF that this app made, in points. */
const sheets = (pdf: Buffer) => [...pdf.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, width, height]) => [Math.round(Number(width)), Math.round(Number(height))])

async function make(page: Page) {
  await button(page, 'Make PDF').click()
  await expect(page.getByRole('heading', { name: /^PDF ready/ })).toBeVisible()
  return save(page)
}

test('puts pictures in order, and turns wide ones sideways', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/#images-to-pdf')
  await add(page, [
    { name: 'wide.jpg', buffer: await paint(page, 800, 400) },
    { name: 'tall.jpg', buffer: await paint(page, 400, 800) },
    { name: 'extra.jpg', buffer: await paint(page, 300, 300) },
  ])
  await expect(names(page)).toHaveText(['wide.jpg', 'tall.jpg', 'extra.jpg'])

  await button(page, 'Move tall.jpg up').focus()
  await page.keyboard.press('Enter')
  await expect(names(page)).toHaveText(['tall.jpg', 'wide.jpg', 'extra.jpg'])
  await expect(button(page, 'Move tall.jpg up')).toBeFocused()
  await button(page, 'Remove extra.jpg').click()
  await expect(names(page)).toHaveText(['tall.jpg', 'wide.jpg'])

  const a4 = await make(page)
  expect(a4.name).toMatch(/^Photos \d{4}-\d\d-\d\d\.pdf$/)
  expect(a4.bytes.toString('latin1', 0, 5)).toBe('%PDF-')
  expect(sheets(a4.bytes)).toEqual([[595, 842], [842, 595]])

  await page.locator('label').filter({ hasText: 'Letter' }).click()
  await expect(page.getByRole('link', { name: 'Save' })).toHaveCount(0)
  expect(sheets((await make(page)).bytes)).toEqual([[612, 792], [792, 612]])

  await page.locator('label').filter({ hasText: 'Fit to picture' }).click()
  const [tall, wide] = sheets((await make(page)).bytes)
  expect(tall![1]! / tall![0]!).toBeCloseTo(2, 1)
  expect(wide![0]! / wide![1]!).toBeCloseTo(2, 1)
  expect(errors).toEqual([])
})

test('leaves out files that cannot be used, and says why', async ({ page }) => {
  await page.goto('/#images-to-pdf')
  await add(page, [
    { name: 'good.jpg', buffer: sample },
    { name: 'broken.jpg', buffer: Buffer.from('nothing like a photo') },
    { name: 'phone.heic', buffer: Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic and so on')]) },
  ])
  await expect(page.getByText('2 pictures could not be used.')).toBeVisible()
  await expect(page.getByText('broken.jpg: This file could not be opened as a photo. Try a JPG or PNG.')).toBeVisible()
  await expect(page.getByText('phone.heic: This device cannot open HEIC photos. Save it as a JPG first.')).toBeVisible()
  await expect(names(page)).toHaveText(['good.jpg'])
})

test('keeps the pictures while other tools are open, until they are removed', async ({ page }) => {
  await page.goto('/#images-to-pdf')
  await add(page, [{ name: 'one.jpg', buffer: sample }])
  await expect(names(page)).toHaveText(['one.jpg'])
  await button(page, 'Back to all tools').click()
  await page.getByRole('link', { name: /^Scan document/ }).click()
  await expect(page.getByText('Scan your first page')).toBeVisible()
  await page.goBack()
  await page.getByRole('link', { name: /^Images to PDF/ }).click()
  await expect(names(page)).toHaveText(['one.jpg'])
  await button(page, 'Remove all').click()
  await expect(names(page)).toHaveCount(0)
})

test('takes dropped pictures, and never lets the browser open them', async ({ page }) => {
  await page.goto('/#images-to-pdf')
  await expect(button(page, 'Add pictures')).toBeVisible()
  const bytes = [...(await paint(page, 50, 50))]
  const taken = await page.evaluate((bytes) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'dropped.jpg', { type: 'image/jpeg' }))
    return ['dragover', 'drop'].map((type) => !document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true })))
  }, bytes)
  expect(taken).toEqual([true, true])
  await expect(names(page)).toHaveText(['dropped.jpg'])
})
