import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { id } = JSON.parse(await readFile('.evalkit/latest.json', 'utf8'))
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(String(err)))
  page.setDefaultTimeout(3000)
  await page.goto(pathToFileURL('.evalkit/runs/' + id + '/report.html').href)
  const tab = async (name) => {
    await page.getByRole('tab', { name, exact: true }).click()
    await page.waitForFunction(
      () =>
        document.querySelectorAll('[role="tabpanel"]').length === 1 &&
        !document.querySelector('[data-ending-style][role="tabpanel"]'),
    )
  }
  const click = (text) => page.getByText(text, { exact: true }).first().click()
  const pos = async (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height]
      })
  await page.locator('tbody').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 15)
  const anchor = await pos('[role=tablist]')
  const top = await pos('.headline')
  const y = (await pos('thead'))[1]
  for (const t of ['Tool coverage', 'Usage', 'Comparison', 'Evaluations']) {
    await tab(t)
    assert.deepEqual(await pos('[role=tablist]'), anchor)
    assert.deepEqual(await pos('.headline'), top)
    assert.equal((await pos('thead'))[1], y)
  }
  // Assert library slots as well as behaviour so a native lookalike cannot silently replace the controls.
  for (const slot of [
    'breadcrumb',
    'stat-group',
    'tabs',
    'data-table',
    'table',
    'data-table-search',
    'input-group',
    'filter',
    'badge',
    'pagination',
  ]) {
    await page
      .locator('[data-slot="' + slot + '"]')
      .first()
      .waitFor({ state: 'attached' })
  }
  assert((await pos('.metrics'))[2] > 200)
  const filter = async (name, option) => {
    await page.getByRole('button', { name, exact: true }).click()
    await page.getByRole('option', { name: new RegExp('^' + option + '\\b') }).click()
    if (await page.getByRole('listbox').isVisible()) await page.keyboard.press('Escape')
  }
  const reset = () => page.locator('[data-data-table-reset]').click()
  await filter('Tags', 'Voice')
  assert.equal(await page.locator('tbody tr').count(), 3)
  await click('Tells a joke on request')
  await page.locator('[data-slot="message"]').first().waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('tbody tr').count(), 3)
  await reset()
  assert.equal(await page.locator('tbody tr').count(), 15)
  await filter('Status', 'Failed')
  await page.getByText('No matching evaluations').waitFor()
  await reset()
  await page.getByPlaceholder('Search evaluations').fill('outage')
  assert.equal(await page.locator('tbody tr').count(), 1)
  await click('Explains a calendar outage')
  const details = await pos('[role=tablist]')
  for (const t of ['State', 'Usage', 'Raw', 'Conversation', 'Trace']) {
    await tab(t)
    assert.deepEqual(await pos('[role=tablist]'), details)
  }
  await page.locator('[data-slot="trace-line"]').first().waitFor()
  await page.locator('[data-slot="item"]').first().waitFor()
  await page.locator('[data-slot="description-list"]').first().waitFor()
  await click('Calendar specialist')
  await page.locator('.trace .json').first().waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByPlaceholder('Search evaluations').inputValue(), 'outage')
  await tab('Comparison')
  assert.match(
    await page.locator('tbody').innerText(),
    /assistant confirmed a booking after both calendar lookups failed/,
  )
  assert.doesNotMatch(await page.locator('tbody').innerText(), /calendar\.book/)
  await filter('Change', 'Unchanged')
  assert.equal(await page.locator('tbody tr').count(), 13)
  await reset()
  await filter('Change', 'Improved')
  assert.equal(await page.locator('tbody tr').count(), 2)
  await page.getByRole('button', { name: /Before .*calendar outage/ }).click()
  assert(
    !(
      await page.getByRole('button', { name: 'Copy inspect command' }).getAttribute('title')
    ).includes(id),
  )
  await page.getByRole('button', { name: 'Show evidence s6' }).click()
  await page.locator('#s6 .json').first().waitFor()
  await click('m2')
  await page.getByText('All booked for Friday at 10!', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const t of ['Comparison', 'Evaluations', 'Tool coverage', 'Usage']) {
    await tab(t)
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  console.log('Offline report passed')
} finally {
  await browser.close()
}
