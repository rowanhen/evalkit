import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { id } = JSON.parse(await readFile('.evalkit/latest.json', 'utf8'))
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 780 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.setDefaultTimeout(3500)
  await page.goto(pathToFileURL('.evalkit/runs/' + id + '/report.html').href)
  const tab = async (name) => {
    await page.getByRole('tab', { name, exact: true }).click()
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[role="tabpanel"]').length === 1 &&
        !document.querySelector('[data-ending-style][role="tabpanel"]'),
    )
  }
  const text = (word) => page.getByText(word, { exact: true }).first()
  await text('Fixture cost').waitFor()
  await tab('Comparison')
  assert.match(await page.locator('tbody').innerText(), /−\$0.00030/)
  assert.match(await page.locator('tbody').innerText(), /exceeded/)
  if (process.env.PREVIEW) await page.screenshot({ path: process.env.PREVIEW + '-compare.png' })
  await page.getByRole('button', { name: /After .*private booking/ }).click()
  await text('Private action · handoff').waitFor()
  assert.equal(await page.locator('[data-slot="message"]').count(), 1)
  await text('ownBookings').waitFor()
  await text('Fault').waitFor()
  if (process.env.PREVIEW) await page.screenshot({ path: process.env.PREVIEW + '-detail.png' })
  await page.keyboard.press('Escape')
  await tab('Usage')
  await text('4').waitFor()
  await text('$0.00120').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const t of ['Comparison', 'Evaluations', 'Usage']) {
    await tab(t)
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  console.log('Workers report passed offline')
} finally {
  await browser.close()
}
