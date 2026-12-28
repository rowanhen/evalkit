import { it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
it('investigates failures, repeats, compares and emits a portable report', () => {
  const dir = mkdtempSync(join(tmpdir(), 'evalkit-cli-'))
  try {
    function cli(args: string[], code = 0) {
      const p = spawnSync(process.execPath, ['dist/cli.js', ...args, '--dir', dir, '--json'], {
        encoding: 'utf8',
      })
      expect(p.status, p.stderr + p.stdout).toBe(code)
      return JSON.parse(p.stdout)
    }
    const broken = cli(['run', 'examples/regression.eval.ts'], 1)
    expect(broken.failed).toBe(2)
    expect(cli(['failures'])).toHaveLength(2)
    expect(cli(['inspect', 'calendar.outage', '--section', 'tools'])).toHaveLength(3)
    cli(['baseline', 'save'])
    const fixed = cli(['run', 'examples/assistant.eval.ts', '--failed', '--against', broken.run])
    expect(fixed.passed).toBe(2)
    const diff = cli(['compare'])
    expect(diff.improved).toHaveLength(2)
    expect(diff.rows[0]).toMatchObject({
      name: 'Explains a calendar outage',
      before: 'failed',
      after: 'passed',
      reason: expect.stringContaining('both calendar lookups failed'),
    })
    expect(readFileSync(fixed.report, 'utf8')).toContain("default-src 'none'")
    expect(
      cli(['run', 'examples/assistant.eval.ts', '--id', 'calendar.book', '--repeat', '2']).passed,
    ).toBe(2)
    expect(cli(['inspect', 'calendar.book', '--iteration', '2']).iteration).toBe(2)
    expect(cli(['summary', '--run', '../outside'], 2).error).toMatch(/Invalid run/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 20000)
