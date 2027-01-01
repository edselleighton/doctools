import { expect, test, type Page } from '../support/test'
import { handle, handlePositions, inspect, sample, upload } from '../support/scan'

const cleanUp = (page: Page) => page.getByRole('button', { name: 'Clean up page' })
const scan = (page: Page) => page.getByAltText('Your clean page')
const saved = (page: Page) => page.getByRole('listitem')
const camera = (page: Page) => page.getByRole('button', { name: 'Use camera' })
const settled = (page: Page) => expect(scan(page)).toHaveAttribute('aria-busy', 'false')

const failure = (page: Page) => page.getByRole('alert')

/** Makes storage full for every new picture. */
const fillStorage = (page: Page) =>
  page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (value instanceof Blob) throw new DOMException('full', 'QuotaExceededError')
      return put.call(this, value, key)
    }
  })

/** Opens the only scan on the home screen, and then its first page. */
async function openSaved(page: Page) {
  await saved(page).getByRole('button', { name: /^Scan \d{4}/ }).click()
  await page.getByRole('button', { name: 'Page 1' }).click()
}

async function scanSample(page: Page) {
  await upload(page, sample)
  await cleanUp(page).click()
  await settled(page)
}

test.beforeEach(({ page }) => page.goto('/#scan'))

test('keeps a scan after a reload, and lets its look be changed later', async ({ page }) => {
  await scanSample(page)
  const upright = await inspect(scan(page))
  await page.reload()
  await settled(page) // Still on the same page.
  expect(await inspect(scan(page))).toEqual(upright)

  await page.getByRole('button', { name: 'Back' }).click()
  await expect(saved(page)).toHaveCount(1)
  await expect(saved(page).locator('img')).toBeVisible()
  await page.reload()
  await openSaved(page)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await settled(page)
  const turned = await inspect(scan(page))
  expect([turned.width, turned.height]).toEqual([upright.height, upright.width])

  await page.reload()
  await settled(page)
  expect(await inspect(scan(page))).toEqual(turned)
})

test('keeps a photo that was not finished, with the outline it was given', async ({ page }) => {
  await upload(page, sample)
  await expect(cleanUp(page)).toBeVisible()
  const found = await handlePositions(page)
  await page.reload()
  await expect(cleanUp(page)).toBeVisible()
  expect(await handlePositions(page)).toEqual(found)

  await page.goBack()
  await openSaved(page)
  // Not just taken any more, so leaving does not delete it.
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Not finished' }).click()
  await cleanUp(page).click()
  await settled(page)
  await page.goBack()
  await expect(saved(page)).toHaveCount(1)
  await expect(page.getByText('Not finished')).toHaveCount(0)
})

test('goes back one screen at a time, and changes nothing by it', async ({ page }) => {
  // A camera that takes its time. Without one, the app goes back by itself.
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => new Promise(() => {}) } }))
  await scanSample(page)
  const before = await inspect(scan(page))
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await expect(cleanUp(page)).toBeVisible()
  await handle(page, 'Bottom left').press('Shift+ArrowUp')
  await page.goBack()
  await settled(page)
  expect(await inspect(scan(page))).toEqual(before)
  await page.goBack()
  await expect(camera(page)).toBeVisible()
  await expect(page.getByRole('status')).toBeEmpty()

  await page.goForward()
  await settled(page)
  await page.goBack()
  await camera(page).click()
  await page.goBack()
  await expect(saved(page)).toHaveCount(1)
})

test('drops the clean-up when the user goes back during it', async ({ page }) => {
  await scanSample(page)
  const before = await inspect(scan(page))
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  for (let i = 0; i < 10; i += 1) await handle(page, 'Bottom left').press('Shift+ArrowUp')
  await page.route('**/vendor/opencv.wasm', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue().catch(() => {})
  })
  await cleanUp(page).click()
  await expect(page.getByRole('status')).toHaveText('Cleaning up the page…')
  await page.goBack()
  await settled(page)
  await page.waitForTimeout(1500)
  expect(await inspect(scan(page))).toEqual(before)
  await page.unroute('**/vendor/opencv.wasm')
  await page.getByRole('button', { name: 'Rotate' }).click()
  await settled(page)
})

test('a double tap on the back arrow does not leave the app', async ({ page }) => {
  await scanSample(page)
  await page.getByRole('button', { name: 'Back' }).evaluate((button: HTMLElement) => {
    button.click()
    button.click()
  })
  await expect(camera(page)).toBeVisible()
  await page.waitForTimeout(300)
  await expect(camera(page)).toBeVisible()
})

test('saves the last change even when the screen is left at once', async ({ page }) => {
  await scanSample(page)
  const upright = await inspect(scan(page))
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await cleanUp(page).click()
  await settled(page)
  const turned = await inspect(scan(page))
  expect([turned.width, turned.height]).toEqual([upright.height, upright.width])
})

test('saves a change to an older scan even when it is left at once', async ({ page }) => {
  await scanSample(page)
  const upright = await inspect(scan(page))
  await page.reload() // The page has to be cleaned up again before it can be turned.
  await settled(page)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.getByRole('button', { name: 'Back' }).click()
  await openSaved(page)
  await settled(page)
  const turned = await inspect(scan(page))
  expect([turned.width, turned.height]).toEqual([upright.height, upright.width])
})

test('says so when a change could not be saved after leaving', async ({ page }) => {
  await scanSample(page)
  await fillStorage(page)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(camera(page)).toBeVisible()
  await expect(failure(page)).toContainText('Your last change was not saved. Storage is full')
  await openSaved(page)
  await settled(page)
  await expect(failure(page)).toBeVisible()
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect(failure(page)).toHaveCount(0)
})

test('still says so when the scan is opened again while it is being saved', async ({ page }) => {
  await scanSample(page)
  await page.reload() // The page has to be cleaned up again first, which takes a while.
  await settled(page)
  await fillStorage(page)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.getByRole('button', { name: 'Back' }).click()
  await openSaved(page)
  await expect(page.getByRole('status')).toHaveText('Saving your last change…')
  await settled(page)
  await expect(page.getByRole('status')).toBeEmpty()
  await expect(failure(page)).toContainText('Your last change was not saved. Storage is full')
})

test('still says so when the corners are opened while the change is being saved', async ({ page }) => {
  await scanSample(page)
  await page.reload()
  await settled(page)
  await fillStorage(page)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await expect(cleanUp(page)).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Drag the corners')
  await expect(failure(page)).toContainText('Your last change was not saved. Storage is full')
})

test('says so when new corners could not be saved after going back', async ({ page }) => {
  await scanSample(page)
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  await expect(cleanUp(page)).toBeVisible()
  // Goes back while the new picture is being written, and only then lets that fail.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key)
      if (value instanceof Blob) {
        IDBObjectStore.prototype.put = put
        let left = false
        addEventListener('popstate', () => (left = true), { once: true })
        const wait = () => {
          if (left) this.transaction.abort()
          else this.get('').onsuccess = wait
        }
        wait()
        history.back()
      }
      return request
    }
  })
  await cleanUp(page).click()
  await settled(page)
  await expect(failure(page)).toContainText('Your last change was not saved.')
})

test('uses the new corners after going back while they were being saved', async ({ page }) => {
  await scanSample(page)
  const before = await inspect(scan(page))
  await page.getByRole('button', { name: 'Adjust corners' }).click()
  for (const name of ['Bottom left', 'Bottom right']) {
    for (let i = 0; i < 14; i += 1) await handle(page, name).press('Shift+ArrowUp')
  }
  // Presses Back at the very moment the new picture is written.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      if (value instanceof Blob) {
        IDBObjectStore.prototype.put = put
        history.back()
      }
      return put.call(this, value, key)
    }
  })
  await cleanUp(page).click()
  await settled(page)
  const shorter = await inspect(scan(page))
  expect(shorter.height).toBeLessThan(before.height * 0.85)
  await page.getByRole('button', { name: 'Rotate' }).click()
  await settled(page)
  const turned = await inspect(scan(page))
  expect([turned.width, turned.height]).toEqual([shorter.height, shorter.width])
})

test('does not offer to discard a photo that another tab has finished', async ({ page, context }) => {
  await upload(page, sample)
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible()
  const other = await context.newPage()
  await other.goto('/#scan')
  await other.getByRole('button', { name: 'Use it here' }).click()
  await openSaved(other)
  await cleanUp(other).click()
  await settled(other)
  await other.close()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(saved(page)).toHaveCount(1)
})

/** What each look's preview shows: its shape, and whether it has any color. */
const previews = (page: Page) =>
  page.locator('.preview canvas').evaluateAll((all) =>
    (all as HTMLCanvasElement[]).map((canvas) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let [white, dark] = [0, 0]
      for (let i = 0; i < data.length; i += 4) {
        if (data[i]! === 255 && data[i + 1]! === 255 && data[i + 2]! === 255) white += 1
        else if (data[i]! < 100) dark += 1
      }
      return { upright: canvas.height > canvas.width, white: white / (data.length / 4), dark }
    }),
  )

test('shows the page in every look, turned like the page', async ({ page }) => {
  await scanSample(page)
  await expect.poll(async () => (await previews(page)).map(({ upright, dark }) => upright && dark > 0)).toEqual([true, true, true, true])
  const [color, , ink, original] = await previews(page)
  expect(color!.white).toBeGreaterThan(0.7)
  expect(ink!.white).toBeGreaterThan(0.7)
  expect(original!.white).toBeLessThan(0.05) // Paper as photographed is never pure white.

  // Several quick turns end with the last one.
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Rotate' }).click()
  await settled(page)
  await expect.poll(async () => (await previews(page)).map(({ upright }) => upright)).toEqual([false, false, false, false])

  // A scan from before there were previews gets them with its next change.
  await page.evaluate(() => new Promise<void>((resolve) => {
    const request = indexedDB.open('doctools')
    request.onsuccess = () => {
      const tx = request.result.transaction('pictures', 'readwrite')
      const store = tx.objectStore('pictures')
      store.getAllKeys().onsuccess = ({ target }) => {
        for (const key of (target as IDBRequest<string[][]>).result) if (key[1]!.startsWith('small-')) store.delete(key)
      }
      tx.oncomplete = () => (request.result.close(), resolve())
    }
  }))
  await page.reload()
  await settled(page)
  await expect(page.locator('.preview canvas')).toHaveCount(0)
  await page.getByRole('radio', { name: 'Grayscale' }).click()
  await expect(page.locator('.preview canvas')).toHaveCount(4)
  await page.reload()
  await expect(page.locator('.preview canvas')).toHaveCount(4)
})

test('fits a small phone, also on its side', async ({ page }) => {
  await scanSample(page)
  for (const size of [{ width: 360, height: 640 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(size)
    for (const control of [page.getByRole('button', { name: 'Save or share' }), page.getByRole('button', { name: 'Back' }), page.getByRole('button', { name: 'Rotate' })]) {
      await expect(control).toBeInViewport({ ratio: 1 })
    }
    expect((await scan(page).boundingBox())!.height).toBeGreaterThan(200)
  }
})

test('goes back to the saved look when a change fails', async ({ page }) => {
  await scanSample(page)
  await page.reload()
  await settled(page)
  await page.route('**/vendor/opencv.wasm', (route) => route.fulfill({ status: 503 }))
  await page.getByRole('radio', { name: 'Grayscale' }).click()
  await expect(failure(page)).toContainText('Could not load the image tools (503)')
  await expect(page.getByRole('radio', { name: 'Color' })).toBeChecked()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(saved(page)).toHaveCount(1)
  await expect(failure(page)).toContainText('not saved') // Still there on the next screen.
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect(failure(page)).toHaveCount(0)
  await page.goForward()
  await settled(page)
  await expect(page.getByRole('button', { name: 'Save or share' })).toHaveAttribute('aria-disabled', 'false')
  await page.unroute('**/vendor/opencv.wasm')
  await page.getByRole('radio', { name: 'Grayscale' }).click()
  await settled(page)
  await expect(page.getByRole('radio', { name: 'Grayscale' })).toBeChecked()
})

test('is used in one tab at a time, and moves when asked', async ({ page, context }) => {
  await scanSample(page)
  const other = await context.newPage()
  await other.goto('/#scan')
  await expect(other.getByRole('heading', { name: 'open in another tab' })).toBeVisible()
  await expect(camera(other)).toHaveCount(0)

  await other.getByRole('button', { name: 'Use it here' }).click()
  await expect(saved(other)).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'open in another tab' })).toBeVisible()

  await other.close()
  await settled(page) // Carries on where it was, without being asked.
})
