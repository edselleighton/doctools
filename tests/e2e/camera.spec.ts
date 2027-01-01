import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '../support/test'
import { expectNear, handlePositions, inspect, sampleCorners, samplePath } from '../support/scan'

// Chromium can play a file as its camera, and a single JPEG is a valid MJPEG video.
const feed = join(mkdtempSync(join(tmpdir(), 'doctools-')), 'feed.mjpeg')
copyFileSync(samplePath, feed)

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium has a fake camera')
// Playwright's small headless browser has no camera support, so this uses installed Chrome
// (in a temporary profile).
test.use({
  channel: 'chrome',
  launchOptions: { args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${feed}`] },
})

const tile = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Page ${number}`) })
const useCamera = (page: Page) => page.getByRole('button', { name: 'Use camera' })
const status = (page: Page) => page.getByRole('status')

/** Opens the camera and returns its video track, which stays readable after the screen closes. */
async function openCamera(page: Page) {
  await useCamera(page).click()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled()
  const track = await page
    .locator('video')
    .evaluateHandle((video: HTMLVideoElement) => (video.srcObject as MediaStream).getVideoTracks()[0]!)
  const state = () => track.evaluate((t) => t.readyState)
  expect(await state()).toBe('live')
  return state
}

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['camera'])
  await page.goto('/#scan')
})

test('goes from camera to a clean page, and turns the camera off', async ({ page }) => {
  const cameraState = await openCamera(page)
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(status(page)).toContainText('Page 1 saved.')
  expect(await cameraState()).toBe('live')
  await page.getByRole('button', { name: 'Done' }).click()
  expect(await cameraState()).toBe('ended')
  await expect(page.getByText('1 page, cleaning up 1…')).toBeVisible()
  await expect(tile(page, 1)).toHaveAccessibleName('Page 1', { timeout: 30_000 })
  await expect(page.getByText('Check edges')).toHaveCount(0)

  await tile(page, 1).click()
  expect((await inspect(page.getByAltText('Your clean page'))).darkestCorner).toBeGreaterThan(240)
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  expectNear(await handlePositions(page), sampleCorners, 0.02)
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(useCamera(page)).toBeEnabled()
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('takes page after page without closing, and cleans them all up', async ({ page }) => {
  await openCamera(page)
  for (let i = 1; i <= 4; i += 1) {
    await page.getByRole('button', { name: 'Take photo' }).click()
    await expect(status(page)).toContainText(`Page ${i} saved.`)
    await expect(page.locator('.taken b')).toHaveText(String(i))
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled()
  }
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 }) // Still following the page.
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('4 pages, cleaning up')).toBeVisible()

  await tile(page, 4).click() // The last one, so surely not done yet.
  await expect(status(page)).toContainText('still being cleaned up')

  // Closing the app in the middle loses nothing: the rest is done the next time.
  await page.reload()
  await expect(page.getByText('4 pages', { exact: true })).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.sheet img')).toHaveCount(4)
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(1)

  // More pages go to the same scan, and Back from there leads home.
  await page.getByRole('listitem').getByRole('button').click()
  await openCamera(page)
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('5 pages', { exact: true })).toBeVisible({ timeout: 30_000 })
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('takes a single photo and goes straight to its corners, and remembers that choice', async ({ page }) => {
  await openCamera(page)
  await expect(page.getByRole('radio', { name: 'Batch' })).toBeChecked()
  await page.getByRole('radio', { name: 'Single' }).check()
  await expect(status(page)).toHaveText('Single: take one photo, then check its corners.')
  await page.setViewportSize({ width: 360, height: 640 })
  for (const name of ['Single', 'Batch']) await expect(page.getByRole('radio', { name })).toBeInViewport({ ratio: 1 })
  const [shutter, mode] = [(await page.getByRole('button', { name: 'Take photo' }).boundingBox())!, (await page.locator('.mode').boundingBox())!]
  // In the middle, give or take: the wide letters of Linux push it aside a little.
  expect(Math.abs(shutter.x + shutter.width / 2 - 180)).toBeLessThan(10)
  expect(mode.x + mode.width).toBeLessThan(shutter.x)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/s6-mode.png` })
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.getByRole('button', { name: 'Clean up page' })).toBeVisible()
  expectNear(await handlePositions(page), sampleCorners, 0.02)
  await page.getByRole('button', { name: 'Clean up page' }).click()
  await expect(status(page)).toHaveText('Your page is ready.')
  await page.goBack() // Home, not the camera.
  await expect(page.getByRole('listitem')).toHaveCount(1)

  // The next page of the same scan, after a reload.
  await page.reload()
  await page.getByRole('listitem').getByRole('button').click()
  await openCamera(page)
  await expect(page.getByRole('radio', { name: 'Single' })).toBeChecked()
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByText('1 page', { exact: true })).toBeVisible()
  await openCamera(page)
  await page.getByRole('radio', { name: 'Batch' }).check()
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.locator('.taken b')).toHaveText('1')
  await expect(page.getByRole('radio')).toHaveCount(0) // No way back in the middle of a batch.
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('2 pages', { exact: true })).toBeVisible({ timeout: 30_000 })
})

test('keeps the pages when the camera is left with Back or by leaving the app', async ({ page }) => {
  await openCamera(page)
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(status(page)).toContainText('Page 1 saved.')
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await openCamera(page)
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(status(page)).toContainText('Page 1 saved.')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(status(page)).toContainText('camera was turned off')
  await expect(tile(page, 1)).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(2)
})

test('keeps a photo when the camera is left before it is ready', async ({ page }) => {
  await page.addInitScript(() => {
    const convert = OffscreenCanvas.prototype.convertToBlob
    OffscreenCanvas.prototype.convertToBlob = async function (options) {
      await new Promise((resolve) => setTimeout(resolve, 700))
      return convert.call(this, options)
    }
  })
  await page.reload()
  for (const leave of [() => page.goBack(), () => page.getByRole('button', { name: 'Cancel' }).click()]) {
    const before = await page.getByRole('listitem').count()
    await openCamera(page)
    await page.getByRole('button', { name: 'Take photo' }).click()
    await leave()
    await expect(page.getByRole('listitem')).toHaveCount(before + 1)
  }
  // A single photo waits for its corners to be checked.
  await openCamera(page)
  await page.getByRole('radio', { name: 'Single' }).check()
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('listitem').first()).toContainText('Not finished')
  await expect(page.getByRole('alert')).toHaveCount(0)

  // One that cannot be saved leads back, with the reason.
  await openCamera(page)
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(status(page)).toContainText('Storage is full')
  await expect(useCamera(page)).toBeEnabled()
  await expect(page.getByRole('listitem')).toHaveCount(3)
})

test('going back while a retake is being saved leads to the new page', async ({ page }) => {
  await openCamera(page)
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('1 page', { exact: true })).toBeVisible({ timeout: 30_000 })
  await tile(page, 1).click()
  await page.getByRole('button', { name: 'Retake' }).click()
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.getByRole('button', { name: 'Clean up page' })).toBeVisible()
  // Keeps the page from being saved until told to go on.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key)
      if (value instanceof Blob) {
        const wait = () => {
          if ('goOn' in window) return
          Object.assign(window, { held: true })
          this.get('').onsuccess = wait
        }
        wait()
      }
      return request
    }
  })
  await page.getByRole('button', { name: 'Clean up page' }).click()
  await page.waitForFunction(() => 'held' in window)
  await page.goBack()
  await expect(status(page)).toHaveText('Saving your last change…')
  await page.evaluate(() => void Object.assign(window, { goOn: true }))
  await expect(page.getByAltText('Your clean page')).toBeVisible()
  await expect(status(page)).toBeEmpty()
  await page.goBack()
  await expect(page.getByText('1 page', { exact: true })).toBeVisible()
})

test('retakes a page, which replaces the old one only at the end', async ({ page }) => {
  await openCamera(page)
  for (let i = 1; i <= 2; i += 1) {
    await page.getByRole('button', { name: 'Take photo' }).click()
    await expect(page.locator('.taken b')).toHaveText(String(i))
  }
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('2 pages', { exact: true })).toBeVisible({ timeout: 30_000 })
  await tile(page, 1).click()
  const retake = async () => {
    await page.getByRole('button', { name: 'Retake' }).click()
    await page.getByRole('button', { name: 'Take photo' }).click()
    await expect(page.getByRole('button', { name: 'Clean up page' })).toBeVisible()
  }

  await page.getByRole('button', { name: 'Retake' }).click()
  await expect(page.getByRole('radio')).toHaveCount(0) // A retake is always one photo.
  await page.getByRole('button', { name: 'Cancel' }).click()
  await retake()
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('heading', { name: 'page 1 of 2' })).toBeVisible()

  await retake()
  await page.getByRole('button', { name: 'Clean up page' }).click()
  await expect(status(page)).toHaveText('Your page is ready.')
  await expect(page.getByRole('heading', { name: 'page 1 of 2' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'page 1 of 2' })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.sheet img')).toHaveCount(2)
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('outlines the page live, exactly over the video', async ({ page }) => {
  await openCamera(page)
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 })
  const points = (await page.locator('polygon').getAttribute('points'))!.split(' ').map((point) => point.split(',').map(Number))
  expectNear(points, sampleCorners, 0.02)

  const video = (await page.locator('video').boundingBox())!
  const overlay = (await page.locator('.viewfinder svg').boundingBox())!
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(overlay[side]).toBeCloseTo(video[side], 0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

/** Gives the fake camera a light. What it is told is collected in `window.asked`. */
async function addLight(page: Page, works = true) {
  await page.addInitScript((works) => {
    const asked: MediaTrackConstraints[] = []
    Object.assign(window, { asked })
    MediaStreamTrack.prototype.getCapabilities = () => ({ torch: true }) as MediaTrackCapabilities
    MediaStreamTrack.prototype.applyConstraints = async (constraints = {}) => {
      asked.push(constraints)
      if (!works) throw new DOMException('No', 'OperationError')
    }
  }, works)
  await page.reload()
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: MediaTrackConstraints[] }).asked)

test('turns the light on and off, and keeps the size of the picture', async ({ page }) => {
  await addLight(page)
  await openCamera(page)
  const light = page.getByRole('button', { name: 'Light' })
  await expect(light).toHaveAttribute('aria-pressed', 'false')
  expect(await asked(page)).toEqual([]) // Off until it is asked for.
  await light.click()
  await expect(light).toHaveAttribute('aria-pressed', 'true')
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 })
  await light.click()
  await expect(light).toHaveAttribute('aria-pressed', 'false')
  const size = { width: { ideal: 2560 }, height: { ideal: 1920 }, resizeMode: { ideal: 'none' } }
  expect(await asked(page)).toEqual([{ ...size, advanced: [{ torch: true }] }, { ...size, advanced: [{ torch: false }] }])
  await light.click()
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.locator('.taken b')).toHaveText('1')
})

test('keeps working when the light does not', async ({ page }) => {
  await addLight(page, false)
  await openCamera(page)
  await expect(status(page)).toContainText('Page found', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Light' }).click()
  await expect(status(page)).toHaveText('The light could not be turned on.')
  await expect(page.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.locator('.taken b')).toHaveText('1')
})

test('shows no light button on a camera without a light', async ({ page }) => {
  await openCamera(page)
  await expect(page.getByRole('button', { name: 'Light' })).toHaveCount(0)
})

test('cancels quietly every time', async ({ page }) => {
  // Repeated because cancelling while a frame is being searched is a matter of timing.
  for (let i = 0; i < 8; i += 1) {
    const cameraState = await openCamera(page)
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(useCamera(page)).toBeVisible()
    await expect(status(page)).toBeEmpty()
    expect(await cameraState()).toBe('ended')
  }
})

test('turns the camera off when the app is left', async ({ page }) => {
  const cameraState = await openCamera(page)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(status(page)).toContainText('camera was turned off')
  expect(await cameraState()).toBe('ended')
})

test('shows an error and turns the camera off when the scanner fails', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/vendor/opencv.wasm', async (route) => {
    await held
    await route.fulfill({ status: 503 })
  })
  const cameraState = await openCamera(page)
  release()
  await expect(status(page)).toContainText('Could not load the image tools (503)')
  expect(await cameraState()).toBe('ended')
  await expect(useCamera(page)).toBeEnabled()
})

test('explains when camera access is refused, leaving upload available', async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await useCamera(page).click()
  await expect(status(page)).toContainText('Camera access was not allowed')
  await expect(page.getByRole('button', { name: 'Choose from photos' })).toBeEnabled()
})

test('the Back button turns the camera off, and a reload does not turn it on', async ({ page }) => {
  const cameraState = await openCamera(page)
  await page.goBack()
  await expect(useCamera(page)).toBeVisible()
  await expect(status(page)).toBeEmpty()
  expect(await cameraState()).toBe('ended')

  await openCamera(page)
  await page.reload()
  await expect(useCamera(page)).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)

  // Back at the start: the next scan works as usual, and Back leads home from it.
  await openCamera(page)
  await page.getByRole('button', { name: 'Take photo' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(tile(page, 1)).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('a photo that fails to save after leaving does not close a newer camera', async ({ page }) => {
  await openCamera(page)
  // Keeps the photo from being saved until told to fail.
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (value, key) {
      const request = add.call(this, value, key)
      if (value instanceof Blob) {
        const wait = () => {
          if ('failNow' in window) this.transaction.abort()
          else this.get('').onsuccess = wait
        }
        wait()
      }
      return request
    }
  })
  await page.getByRole('button', { name: 'Take photo' }).click()
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeDisabled()
  await page.goBack()
  const cameraState = await openCamera(page)
  await page.evaluate(() => void Object.assign(window, { failNow: true }))
  await expect(page.getByRole('alert')).toContainText('Your photo was not saved.')
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled()
  expect(await cameraState()).toBe('live')
})
