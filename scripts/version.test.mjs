import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { nextVersion } from './version.mjs'
describe('Release versions', () => {
	test('when several commits are eligible, uses the largest release and skips maintenance', () => {
		const next = (...messages) => nextVersion('1.2.3', messages)
		assert.equal(next(), null)
		assert.equal(next('docs: install', 'chore(deps): bump'), null)
		assert.equal(next('fix: tabs'), '1.2.4')
		assert.equal(next('perf(engine): reduce work'), '1.2.4')
		assert.equal(next('feat: reports', 'fix: labels'), '1.3.0')
		assert.equal(next('feat(api)!: replace API', 'feat: reports'), '2.0.0')
		assert.equal(next('refactor: change\n\nBREAKING CHANGE: renamed'), '2.0.0')
		assert.throws(() => nextVersion('1.2.3-beta', []))
	})
})
