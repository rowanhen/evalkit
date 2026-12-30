import { fileURLToPath } from 'node:url'
const bin = fileURLToPath(new URL('./cli.js', import.meta.resolve('@leitware/evalkit')))
const vitest = fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json')))
const config = fileURLToPath(new URL('./vitest.config.ts', import.meta.url))
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
const argsIn = process.argv.slice(2)
if (argsIn[0] === '--live') {
  const liveConfig = fileURLToPath(new URL('./vitest.live.config.ts', import.meta.url))
  if (argsIn.length !== 1 && !(argsIn.length === 3 && argsIn[1] === '-t' && argsIn[2]?.trim()))
    throw Error('Usage: node demo.mjs --live [-t <test name>]')
  // A real run can fail. Preserve Vitest's output, status and saved report.
  const child = spawnSync(
    process.execPath,
    [vitest, 'run', '--config', liveConfig, ...argsIn.slice(1)],
    {
      stdio: 'inherit',
    },
  )
  if (child.error) throw child.error
  process.exit(child.status ?? 1)
}
if (argsIn.length) throw Error('Usage: node demo.mjs [--live [-t <test name>]]')

function command(args, code = 0, env = process.env) {
  const child = spawnSync(process.execPath, args, { encoding: 'utf8', env })
  if (child.error) throw child.error
  if (child.status !== code) throw Error(child.stdout + child.stderr)
  return child.stdout
}
const cli = (...args) => JSON.parse(command([bin, ...args, '--json']))
const latest = () =>
  existsSync('.evalkit/latest.json')
    ? JSON.parse(readFileSync('.evalkit/latest.json', 'utf8')).id
    : null
function run(extra) {
  const prior = latest()
  const output = command([vitest, 'run', '--config', config], extra ? 1 : 0, {
    ...process.env,
    EVALKIT_EXTRA_STEPS: extra ? '1' : '0',
  })
  const id = latest()
  assert(
    id && id !== prior && output.includes(id),
    'Vitest did not save the expected run. ' + output,
  )
  const stats = cli('summary', '--run', id)
  assert.equal(stats.total, 3)
  assert.equal(stats.passed, extra ? 1 : 3)
  const failures = cli('failures', '--run', id)
  assert.deepEqual(
    failures.map((f) => f.id).sort(),
    extra ? ['club.offline', 'scheduled.retry'] : [],
  )
  for (const failed of failures) {
    assert.equal(failed.failures.length, 1)
    assert.equal(failed.failures[0].kind, 'assertion')
    assert.match(failed.failures[0].message, /^Agent budget/)
  }
  const rows = readFileSync('.evalkit/runs/' + id + '/results.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const calls = rows.flatMap((r) => r.spans).filter((s) => s.type === 'model').length
  assert.equal(calls, extra ? 6 : 4)
  console.log(
    (extra ? 'Before' : 'After ') +
      ' · ' +
      stats.passed +
      '/3 passed · ' +
      calls +
      ' model calls · $' +
      stats.usage.usd.toFixed(5) +
      ' at fixture rates',
  )
  return id
}
const before = run(true)
const after = run(false)
const args = ['--run', after, '--against', before]
const comparison = cli('compare', ...args)
assert.equal(comparison.improved.length, 2)
assert.equal(comparison.unchanged.length, 1)
assert.equal(comparison.usdDelta.toFixed(5), '-0.00060')
console.log(command([bin, 'compare', ...args]))
console.log('Local Workers comparison\n' + cli('report', ...args).report)
