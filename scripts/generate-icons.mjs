// Renders the app icons in public/icons from public/favicon.svg. Run it again only when the
// favicon changes: node scripts/generate-icons.mjs (needs Playwright with Chromium installed).
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const root = resolve(import.meta.dirname, '..')
const svg = readFileSync(resolve(root, 'public/favicon.svg'), 'utf8')
const outDir = resolve(root, 'public/icons')
mkdirSync(outDir, { recursive: true })

// "full" icons fill the square in navy, for launchers that cut their own shape (maskable, iOS).
// The logo then sits in the inner 70 percent, inside the maskable safe zone.
const icons = [
  { file: 'icon-192.png', size: 192, full: false },
  { file: 'icon-512.png', size: 512, full: false },
  { file: 'icon-maskable-512.png', size: 512, full: true },
  { file: 'apple-touch-icon.png', size: 180, full: true },
]

const browser = await chromium.launch()
try {
  for (const icon of icons) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } })
    const logo = icon.full ? Math.round(icon.size * 0.7) : icon.size
    await page.setContent(
      `<body style="margin:0;display:flex;align-items:center;justify-content:center;width:${icon.size}px;height:${icon.size}px;background:${icon.full ? '#10163F' : 'transparent'}">
        <div style="width:${logo}px;height:${logo}px">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>
      </body>`,
    )
    await page.screenshot({ path: resolve(outDir, icon.file), omitBackground: !icon.full })
    await page.close()
  }
} finally {
  await browser.close()
}
