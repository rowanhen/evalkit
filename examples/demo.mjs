import { spawnSync } from 'node:child_process'
function cli(args, expected = 0) {
  const child = spawnSync(process.execPath, ['dist/cli.js', ...args, '--json'], {
    encoding: 'utf8',
  })
  if (child.status !== expected) throw Error(child.stderr + child.stdout)
  return JSON.parse(child.stdout)
}
const before = cli(['run', 'examples/regression.eval.ts'], 1)
console.log('Before · ' + before.passed + '/' + before.total + ' passed')
for (const f of cli(['failures', '--run', before.run]))
  console.log('  ✗ ' + f.name + ' · ' + f.failures[0].message)
const after = cli(['run', 'examples/assistant.eval.ts', '--against', before.run])
console.log(
  'After  · ' + after.passed + '/' + after.total + ' passed in ' + after.durationMs + ' ms',
)
for (const item of after.comparison.rows)
  if (item.change === 'improved') console.log('  ✓ ' + item.name)
console.log('\nOffline comparison report\n' + after.report)
