/** Regenerates the sample "photo" used by the tests: made-up text, no real document. */
import { chromium } from '@playwright/test'

const html = `<!doctype html><style>
  body { margin: 0; width: 1200px; height: 1600px; overflow: hidden; perspective: 2200px;
    background: linear-gradient(120deg, #4a3a2c, #2b2119); }
  #page { position: absolute; left: 170px; top: 170px; width: 860px; height: 1216px; box-sizing: border-box;
    padding: 90px 80px; background: #fbfaf6; color: #1b1b1b; font: 34px/1.6 Georgia, serif;
    transform: rotateX(14deg) rotateY(-9deg) rotateZ(4deg); }
  h1 { font-size: 58px; margin: 0 0 40px; }
</style><div id="page"><h1>Garden Club Notes</h1>
<p>Meeting date: 14 March 2025</p>
<p>The tomato seedlings are ready to plant. Please bring gloves and a small shovel.</p>
<p>Seeds and soil: 42.50<br>Watering cans: 18.00<br>Total: 60.50</p></div>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } })
await page.setContent(html)
await page.screenshot({ path: 'tests/fixtures/page.jpg', type: 'jpeg', quality: 85 })
await browser.close()
