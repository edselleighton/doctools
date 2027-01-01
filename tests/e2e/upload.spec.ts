import { crc32, deflateSync } from 'node:zlib'
import { expect, privateTest, test, type Page } from '../support/test'
import { download, expectNear, handle, handlePositions, inspect, sample, sampleCorners, upload } from '../support/scan'

const cleanUp = (page: Page) => page.getByRole('button', { name: 'Clean up page' })
const photo = (page: Page) => page.getByAltText('Your photo')

/** Draws a picture in the browser, for photos that would be too big to keep as files. */
async function draw(page: Page, width: number, height: number, square: boolean) {
  const base64 = await page.evaluate(([width, height, square]) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    context.fillStyle = '#665'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#eee'
    if (square) context.fillRect(width * 0.2, height * 0.2, width * 0.6, height * 0.6)
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]!
  }, [width, height, square] as const)
  return Buffer.from(base64, 'base64')
}

/** Marks a JPEG as "turn a quarter to the right", the way phones store sideways photos. */
function sideways(jpeg: Buffer) {
  const exif = Buffer.from('ffe1002245786966000049492a000800000001001201030001000000060000000000000000', 'hex')
  exif.writeUInt16BE(exif.length - 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)])
}

test.beforeEach(({ page }) => page.goto('/#scan'))

test('turns an uploaded photo into a clean, straight page', async ({ page }) => {
  await upload(page, sample)
  await expect(page.getByRole('status')).toContainText('Page found')
  expectNear(await handlePositions(page), sampleCorners, 0.02)

  await cleanUp(page).click()
  await expect(page.getByRole('status')).toHaveText('Your page is ready.')
  const scan = await inspect(page.getByAltText('Your clean page'))
  expect(scan.darkestCorner).toBeGreaterThan(240)
  expect(scan.height / scan.width).toBeGreaterThan(1.3)
  expect(scan.height / scan.width).toBeLessThan(1.5)

  await page.getByRole('button', { name: 'Save or share' }).click()
  expect((await download(page)).name).toMatch(/^Scan \d{4}-\d\d-\d\d \d\d\.\d\d\.pdf$/)
})

test('crops to corners moved by dragging and by keyboard, and remembers them', async ({ page }) => {
  await upload(page, sample)
  await expect(cleanUp(page)).toBeVisible()
  const before = await handlePositions(page)
  const box = (await photo(page).boundingBox())!

  // Grab the handle off-center: it must not jump to the finger.
  const corner = (await handle(page, 'Bottom right').boundingBox())!
  const start = { x: corner.x + corner.width / 2 + 9, y: corner.y + corner.height / 2 - 7 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await expect(page.locator('.magnifier')).toBeVisible()
  await page.mouse.move(start.x, start.y - box.height * 0.3, { steps: 5 })
  await page.mouse.up()
  await expect(page.locator('.magnifier')).toHaveCount(0)

  await handle(page, 'Bottom left').focus()
  for (let i = 0; i < 14; i += 1) await page.keyboard.press('Shift+ArrowUp')
  const moved = await handlePositions(page)
  expectNear(moved, [before[0]!, before[1]!, [before[2]![0], before[2]![1] - 0.3], [before[3]![0], before[3]![1] - 0.28]], 0.01)

  await cleanUp(page).click()
  const scan = await inspect(page.getByAltText('Your clean page'))
  expect(scan.height / scan.width).toBeLessThan(1.05)
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await expect(cleanUp(page)).toBeVisible()
  expectNear(await handlePositions(page), moved, 0.01)
})

test('keeps the finished scan when adjusting is cancelled or fails', async ({ page }) => {
  await upload(page, sample)
  await cleanUp(page).click()
  const scan = page.getByAltText('Your clean page')
  await expect(scan).toBeVisible()
  const finished = await inspect(scan)

  const adjust = page.getByRole('button', { name: 'Adjust corners' })
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await adjust.click()
  await expect(cleanUp(page)).toBeVisible()
  const original = await handlePositions(page)
  await handle(page, 'Top left').press('Shift+ArrowDown')
  await cancel.click()
  await expect(scan).toBeVisible()
  expect(await inspect(scan)).toEqual(finished)

  await page.route('**/vendor/opencv.wasm', (route) => route.fulfill({ status: 503 }))
  await adjust.click()
  for (let i = 0; i < 5; i += 1) await handle(page, 'Top left').press('Shift+ArrowDown')
  const [topLeft, ...others] = original
  const moved = [[topLeft![0], topLeft![1] + 0.1], ...others]
  expectNear(await handlePositions(page), moved, 0.01)
  await cleanUp(page).click()
  await expect(page.getByRole('status')).toContainText('Could not load the image tools (503)')
  await expect(cleanUp(page)).toBeVisible()
  expectNear(await handlePositions(page), moved, 0.01)
  await cancel.click()
  await expect(scan).toBeVisible()
  expect(await inspect(scan)).toEqual(finished)

  await page.unroute('**/vendor/opencv.wasm')
  await adjust.click()
  await expect(cleanUp(page)).toBeVisible()
  expectNear(await handlePositions(page), original, 0.01)
  await cleanUp(page).click()
  await expect(scan).toBeVisible()
})

test('discarding a new photo goes home and keeps nothing', async ({ page }) => {
  await upload(page, sample)
  await expect(cleanUp(page)).toBeVisible()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('button', { name: 'Use camera' })).toBeVisible()
  await expect(page.getByRole('status')).toBeEmpty()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Use camera' })).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(0)
})

test('announces every step in one lasting message area and keeps focus in the app', async ({ page }) => {
  const area = await page.getByRole('status').elementHandle()
  const announced = (text: string) => expect.poll(() => area!.textContent()).toContain(text)
  const focused = () => page.evaluate(() => document.activeElement?.tagName)
  await upload(page, sample)
  await announced('Page found')
  expect(await focused()).toBe('MAIN')
  await cleanUp(page).click()
  await announced('Your page is ready.')
  expect(await focused()).toBe('MAIN')
  await page.getByRole('button', { name: 'Back' }).click()
  await upload(page, Buffer.from('not a photo'))
  await announced('could not be opened as a photo')
  expect(await area!.evaluate((element) => element.isConnected)).toBe(true)
})

test('keeps corners inside the photo and refuses crossed ones', async ({ page }) => {
  await upload(page, sample)
  await expect(cleanUp(page)).toBeEnabled()
  const box = (await photo(page).boundingBox())!
  const corner = (await handle(page, 'Top left').boundingBox())!
  await page.mouse.move(corner.x + 24, corner.y + 24)
  await page.mouse.down()
  await page.mouse.move(box.x - 60, box.y - 60, { steps: 3 })
  expect((await handlePositions(page))[0]![0]).toBeCloseTo(0, 2)
  await page.mouse.move(box.x + box.width * 0.98, box.y + box.height * 0.98, { steps: 3 })
  await page.mouse.up()
  await expect(page.getByRole('status')).toContainText('corners cross')
  await expect(cleanUp(page)).toBeDisabled()
})

test('lets the user mark the page when none is found', async ({ page }) => {
  await upload(page, await draw(page, 1000, 800, false))
  await expect(page.getByRole('status')).toContainText('No page edges were found')
  expectNear(await handlePositions(page), [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]], 0.01)
  await cleanUp(page).click()
  await expect(page.getByAltText('Your clean page')).toBeVisible()
})

test('shows sideways phone photos upright', async ({ page }) => {
  await upload(page, sideways(sample))
  await expect(page.getByRole('status')).toContainText('Page found')
  const { width, height } = await inspect(photo(page))
  expect([width, height]).toEqual([1600, 1200])
})

test('removes hidden details, such as location, from uploaded photos', async ({ page }) => {
  // Keep every picture the app makes, to look inside them afterwards.
  await page.evaluate(() => {
    const made: Blob[] = ((window as unknown as { made: Blob[] }).made = [])
    const create = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob: Blob) => (made.push(blob), create(blob))
  })
  await upload(page, sideways(sample))
  await cleanUp(page).click()
  await expect(page.getByAltText('Your clean page')).toBeVisible()
  const hasDetails = await page.evaluate(() =>
    Promise.all((window as unknown as { made: Blob[] }).made.map(async (blob) => (await blob.text()).includes('Exif'))),
  )
  // The uploaded file has them; the photo shown and the finished scan must not.
  expect(hasDetails).toEqual([true, false, false])
})

test('shrinks very large photos and still finds the page', async ({ page }) => {
  await upload(page, await draw(page, 6000, 4500, true))
  await expect(page.getByRole('status')).toContainText('Page found', { timeout: 15_000 })
  const { width, height } = await inspect(photo(page))
  expect(width).toBeLessThanOrEqual(3000)
  expect(width * height).toBeLessThanOrEqual(8_000_000)
  expectNear(await handlePositions(page), [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]], 0.02)
})

test('explains when a file is not a photo, and allows another try', async ({ page }) => {
  await upload(page, Buffer.from('not a photo'))
  await expect(page.getByRole('status')).toContainText('could not be opened as a photo')
  await upload(page, sample)
  await expect(page.getByRole('status')).toContainText('Page found')
})

test('returns home with a message when the image tools cannot load', async ({ page }) => {
  await page.route('**/vendor/opencv.wasm', (route) => route.fulfill({ status: 503 }))
  await upload(page, sample)
  await expect(page.getByRole('status')).toContainText('Could not load the image tools (503)')
  await expect(page.getByRole('button', { name: 'Choose from photos' })).toBeEnabled()

  // The photo was not lost.
  await page.unroute('**/vendor/opencv.wasm')
  await page.getByRole('button', { name: 'Not finished' }).click() // The scan, and then its page.
  await page.getByRole('button', { name: 'Page 1 Not finished' }).click()
  await expect(page.getByRole('status')).toContainText('Page found')
  expectNear(await handlePositions(page), sampleCorners, 0.02)
})

test('fits the phone screen on every step', async ({ page }) => {
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  await upload(page, sample)
  await expect(cleanUp(page)).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)
  await cleanUp(page).click()
  await expect(page.getByAltText('Your clean page')).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)
})

/** What a displayed or saved picture looks like: its size, its colors, and where its ink is. */
function describe(page: Page, src: string) {
  return page.evaluate(async (src) => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
    let [white, colored, middling, ink, x, y] = [0, 0, 0, 0, 0, 0]
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
      if (Math.min(r, g, b) === 255) white += 1
      if (Math.max(r, g, b) - Math.min(r, g, b) > 24) colored += 1
      if (g > 60 && g < 195) middling += 1
      if (g < 100) {
        ink += 1
        x += (i / 4) % width
        y += Math.floor(i / 4 / width)
      }
    }
    const all = width * height
    return { width, height, white: white / all, colored: colored / all, middling: middling / all, inkX: x / ink / width, inkY: y / ink / height }
  }, src)
}

test('changes the look and turns the page, and saves what is shown', async ({ page }) => {
  await upload(page, sample)
  await cleanUp(page).click()
  const scan = page.getByAltText('Your clean page')
  const settled = async () => {
    await expect(scan).toHaveAttribute('aria-busy', 'false')
    return describe(page, (await scan.getAttribute('src'))!)
  }
  const color = await settled()
  await expect(page.getByRole('radio', { name: 'Color' })).toBeChecked()

  await page.getByRole('radio', { name: 'Original' }).check()
  // Paper as photographed is never pure white. Cleaned paper is.
  expect(color.white).toBeGreaterThan(0.8)
  expect((await settled()).white).toBeLessThan(0.05)

  await page.getByRole('radio', { name: 'Grayscale' }).check()
  expect((await settled()).colored).toBe(0)

  await page.getByRole('radio', { name: 'Black & white' }).check()
  const ink = await settled()
  expect(ink.colored).toBe(0)
  expect(ink.middling).toBeLessThan(color.middling / 2)

  const rotate = page.getByRole('button', { name: 'Rotate' })
  await rotate.click()
  await expect(page.getByRole('status')).toHaveText('Page turned 90 degrees to the right.')
  const turned = await settled()
  expect([turned.width, turned.height]).toEqual([ink.height, ink.width])
  expect(turned.inkX).toBeCloseTo(1 - ink.inkY, 1) // The top is now on the right.
  expect(turned.inkY).toBeCloseTo(ink.inkX, 1)

  await page.getByRole('button', { name: 'Save or share' }).click()
  await page.getByRole('radio', { name: 'JPG' }).check()
  const { content } = await download(page)
  expect(await describe(page, `data:image/jpeg;base64,${content.toString('base64')}`)).toEqual(turned)
  await page.keyboard.press('Escape')

  // The choices last while the corners are adjusted, and start over with a new photo.
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  expect(await settled()).toEqual(turned)
  for (let i = 0; i < 3; i += 1) await rotate.click()
  expect(await settled()).toEqual(ink)
  await page.getByRole('button', { name: 'Back' }).click()
  await upload(page, sample)
  await cleanUp(page).click()
  await expect(page.getByRole('radio', { name: 'Color' })).toBeChecked()
  expect(await settled()).toEqual(color)
})

test('makes one picture at a time, and saves only the latest', async ({ page }) => {
  await upload(page, sample)
  await cleanUp(page).click()
  const scan = page.getByAltText('Your clean page')
  await expect(scan).toHaveAttribute('aria-busy', 'false')
  const upright = await inspect(scan)
  // Slow the work down, and count how many pictures are being made at once.
  await page.evaluate(() => {
    const count = { now: 0, most: 0, all: 0 }
    const open = window.createImageBitmap.bind(window) as (blob: Blob) => Promise<ImageBitmap>
    Object.assign(window, {
      count,
      createImageBitmap: async (blob: Blob) => {
        if (blob.size < 20_000) return open(blob) // The small previews.
        count.all += 1
        count.most = Math.max(count.most, (count.now += 1))
        await new Promise((resolve) => setTimeout(resolve, 500))
        count.now -= 1
        return open(blob)
      },
    })
  })
  const save = page.getByRole('button', { name: 'Save or share' })
  const rotate = page.getByRole('button', { name: 'Rotate' })
  for (let i = 0; i < 3; i += 1) await rotate.click()
  await expect(save).toHaveAttribute('aria-disabled', 'true')
  await save.click({ force: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(scan).toHaveAttribute('aria-busy', 'false')
  await expect(save).toHaveAttribute('aria-disabled', 'false')
  const turned = await inspect(scan)
  expect([turned.width, turned.height]).toEqual([upright.height, upright.width])
  const count = await page.evaluate(() => (window as unknown as { count: { most: number; all: number } }).count)
  expect(count.most).toBe(1)
  expect(count.all).toBeLessThanOrEqual(4) // Two of the three turns at most, each with a thumbnail.
})

/** A plain gray PNG: a tiny file, however many pixels it has. */
function hugePng(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 1 // One bit per pixel.
  const rows = deflateSync(Buffer.alloc((1 + Math.ceil(width / 8)) * height))
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))])
}

test('turns away photos that are too big for a phone to open', async ({ page }) => {
  await upload(page, hugePng(12_000, 12_000), 'huge.png', 'image/png')
  await expect(page.getByRole('status')).toContainText('too many pixels')
  await upload(page, Buffer.alloc(41_000_000))
  await expect(page.getByRole('status')).toContainText('This file is too big')
  await upload(page, sample)
  await expect(page.getByRole('status')).toContainText('Page found')
})

privateTest('explains that Safari keeps no pictures in a private window', async ({ page, browserName }) => {
  privateTest.skip(browserName !== 'webkit', 'Other browsers can')
  await page.goto('/#scan')
  await upload(page, sample)
  await expect(page.getByRole('status')).toContainText('open DocTools in a normal one')
})
