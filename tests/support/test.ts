import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base } from '@playwright/test'

export { expect, type Locator, type Page } from '@playwright/test'

export { test as privateTest } from '@playwright/test'

/**
 * Playwright gives each test a private window. In one, WebKit cannot keep pictures, which the scanner
 * needs, so there a test gets a normal window with an empty profile of its own.
 */
export const test = base.extend({
  context: async ({ context, browserName, playwright, baseURL, serviceWorkers, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch }, use) => {
    if (browserName !== 'webkit') return use(context)
    const profile = mkdtempSync(join(tmpdir(), 'doctools-profile-'))
    const own = await playwright.webkit.launchPersistentContext(profile, {
      baseURL, serviceWorkers, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch,
    })
    await use(own)
    await own.close()
    rmSync(profile, { recursive: true, force: true })
  },
})
