import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
const id = JSON.parse(await readFile('.evalkit/latest.json', 'utf8')).id
const url = pathToFileURL(process.argv[2] ?? '.evalkit/runs/' + id + '/report.html').href
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const p = await browser.newPage({
      offline: true,
      reducedMotion,
      viewport: { width: 1280, height: 800 },
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(4500)
    await p.goto(url)
    const ready = p.locator('[data-slot="tabs-indicator"][data-ready]')
    const settle = async () => {
      await ready.waitFor({ state: 'attached' })
      await p.waitForFunction(
        () =>
          document.querySelectorAll('[role="tabpanel"]').length === 1 &&
          !document.querySelector('[role="tabpanel"][data-ending-style]'),
      )
      await p.evaluate(async () => {
        await Promise.allSettled(
          [...document.querySelectorAll('[role="tabpanel"],[data-slot="tabs-indicator"]')].flatMap(
            (el) => el.getAnimations().map((a) => a.finished),
          ),
        )
      })
      const delta = await p.evaluate(() => {
        const selected = document
          .querySelector('[role="tab"][aria-selected="true"]')
          .getBoundingClientRect()
        const key = document.querySelector('[data-slot="tabs-indicator"]').getBoundingClientRect()
        return Math.max(Math.abs(selected.x - key.x), Math.abs(selected.width - key.width))
      })
      assert(delta <= 1.5, 'Selection indicator is misaligned by ' + delta)
    }
    const switchTabs = async () => {
      await settle()
      const prior = await p.getByRole('tablist').boundingBox()
      const evidence = await p.evaluate(async () => {
        const strip = document.querySelector('[role="tablist"]')
        const log = []
        function started(e) {
          log.push(e.propertyName)
        }
        document.addEventListener('transitionrun', started)
        strip.querySelectorAll('[role="tab"]')[1].click()
        await new Promise((done) => setTimeout(done, 160))
        document.removeEventListener('transitionrun', started)
        return log
      })
      const animated = reducedMotion === 'no-preference'
      assert.equal(
        evidence.some((k) => k.startsWith('--kf-')),
        animated,
        'Tab indicator motion',
      )
      assert.equal(evidence.includes('translate'), animated, 'Panel motion')
      await settle()
      assert.deepEqual(await p.getByRole('tablist').boundingBox(), prior)
      await p.getByRole('tab').first().click()
      await p.getByRole('tab').last().click()
      await p.getByRole('tab').first().click()
      await settle()
      assert.equal(await p.locator('[role=tabpanel]').count(), 1)
      assert.deepEqual(await p.getByRole('tablist').boundingBox(), prior)
    }
    await settle()
    const badge = p
      .locator(
        'tbody [data-slot="badge"][data-variant="success"], tbody [data-slot="badge"][data-variant="destructive"]',
      )
      .first()
    await badge.waitFor()
    assert.equal(await badge.locator('[data-slot="badge-dot"]').count(), 1)
    const animation = await badge.evaluate((el) => getComputedStyle(el).animationName)
    assert.equal(animation, reducedMotion === 'reduce' ? 'none' : 'kf-badge-in')
    await switchTabs()
    await p.locator('tbody tr').first().locator('button').first().click()
    await p.getByRole('tab', { name: 'Conversation', exact: true }).waitFor()
    await switchTabs()
    await p.keyboard.press('Escape')
    await settle()
    for (const width of [390, 768, 1024]) {
      await p.setViewportSize({ width, height: 820 })
      for (const tab of await p.getByRole('tab').all()) {
        await tab.click()
        await settle()
        assert(
          await p.evaluate(() => document.body.scrollWidth <= innerWidth),
          'Page overflow at ' + width,
        )
      }
    }
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log('Composables tab motion, reduced motion, status badges and layout passed')
} finally {
  await browser.close()
}
