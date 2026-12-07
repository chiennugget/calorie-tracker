// Renders the PWA icons from public/favicon.svg. Run after editing the SVG: npm run icons
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const svg = readFileSync('public/favicon.svg', 'utf8')
const fullBleed = svg.replace(/ rx="\d+"/, '') // iOS and Android masks round the corners themselves
// Maskable icons are cropped to a circle, so keep the artwork inside the central 80% safe zone.
const maskable = fullBleed.replace('<g id="art">', '<g id="art" transform="translate(51.2 51.2) scale(0.8)">')

const outputs = [
  { file: 'icon-192.png', size: 192, src: svg },
  { file: 'icon-512.png', size: 512, src: svg },
  { file: 'icon-maskable-512.png', size: 512, src: maskable },
  { file: 'apple-touch-icon.png', size: 180, src: fullBleed },
]

const browser = await chromium.launch()
for (const { file, size, src } of outputs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  const url = `data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}`
  await page.setContent(`<style>body{margin:0}</style><img src="${url}" width="${size}" height="${size}">`)
  await page.screenshot({ path: `public/${file}`, omitBackground: true })
  await page.close()
  console.log(`public/${file}`)
}
await browser.close()
