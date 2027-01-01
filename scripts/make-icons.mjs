/** Draws the app's icons as PNGs from public/icon.svg. Run it again after changing that file. */
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const icon = readFileSync('public/icon.svg', 'utf8')
// Phones cut these to a shape of their own, so the color has to reach the corners.
const full = icon.replace(' rx="7"', '')
if (full === icon) throw new Error('The rounded corners were not found in public/icon.svg')

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, svg] of [
  ['icon-192', 192, icon],
  ['icon-512', 512, icon],
  ['maskable-512', 512, full],
  ['apple-180', 180, full],
]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: ${size}px; height: ${size}px }</style>${svg}`)
  await page.screenshot({ path: `public/icons/${name}.png`, omitBackground: true })
}
await browser.close()
