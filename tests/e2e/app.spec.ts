import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { parseSiteHeaders } from '../../config/headers'

declare global {
  interface Window {
    violations: string[]
    inlineRan?: boolean
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.violations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.violations.push(event.effectiveDirective)
    })
  })
})

test('loads cleanly and stays on this site', async ({ page, baseURL }) => {
  const errors: string[] = []
  const outside: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== baseURL) outside.push(request.url())
  })

  await page.goto('/', { waitUntil: 'networkidle' })

  await expect(page.getByRole('heading', { name: 'DocTools' })).toBeVisible()
  await expect(page.getByText('Your newest scans will show here.')).toBeVisible()
  expect(await page.evaluate(() => window.violations)).toEqual([])
  expect(errors).toEqual([])
  expect(outside).toEqual([])
})

test('fits the phone screen without sideways scrolling', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'DocTools' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('sends the deployed security headers', async ({ request }) => {
  const file = new URL('../../public/_headers', import.meta.url)
  const received = (await request.get('/')).headers()
  for (const [name, value] of Object.entries(parseSiteHeaders(readFileSync(file, 'utf8')))) {
    expect(received[name.toLowerCase()], name).toBe(value)
  }
})

test('blocks inline scripts', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.inlineRan = true'
    document.head.append(script)
  })
  await expect.poll(() => page.evaluate(() => window.violations)).toContain('script-src-elem')
  expect(await page.evaluate(() => window.inlineRan)).toBeUndefined()
})
