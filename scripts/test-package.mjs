import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'evalkit-consumer-'))
try {
  const packed = JSON.parse(
    execFileSync('npm', ['pack', '--pack-destination', dir, '--json', '--ignore-scripts'], {
      encoding: 'utf8',
    }),
  )
  // npm 11 returns an array, npm 12 keys the result by package name.
  const [pkg] = Object.values(packed)
  assert.equal(pkg.name, '@leitware/evalkit')
  for (const { path } of pkg.files)
    assert.match(
      path,
      /^(?:package\.json|LICENSE|README\.md|(?:dist|skills|examples|workers)\/.+)$/,
    )
  for (const path of [
    'dist/cli.js',
    'dist/index.d.ts',
    'dist/viewer.js',
    'dist/viewer.css',
    'dist/notices.txt',
    'skills/evalkit/SKILL.md',
    'workers/entry.ts',
    'dist/agents.d.ts',
    'workers/agents/entry.ts',
    'workers/agents/memory.worker.ts',
    'workers/agents/vitest.config.ts',
    'workers/agents/tsconfig.json',
    'workers/model.ts',
    'workers/runtime.ts',
    'workers/vitest.live.config.ts',
    'examples/live-starter.eval.ts',
  ])
    assert(
      pkg.files.some((file) => file.path === path),
      path + ' missing from package',
    )
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'evalkit-consumer', private: true, type: 'module' }),
  )
  execFileSync(
    'npm',
    ['install', '--no-audit', '--no-fund', '--prefer-offline', join(dir, pkg.filename)],
    { cwd: dir, stdio: 'inherit' },
  )
  const cli = (...args) =>
    JSON.parse(
      execFileSync(join(dir, 'node_modules/.bin/evalkit'), [...args, '--json'], {
        cwd: dir,
        encoding: 'utf8',
      }),
    )
  assert.deepEqual(cli('--version'), { version: pkg.version })
  cli('init', '--skill')
  const run = cli('run')
  assert.equal(run.passed, 1)
  assert.match(readFileSync(join(dir, run.report), 'utf8'), /Echoes a greeting/)
  assert.equal(cli('inspect', 'echo').status, 'passed')
  const workers = cli('init', '--workers')
  assert.equal(workers.live, 'node evalkit-workers/demo.mjs --live')
  assert.match(
    readFileSync(join(dir, 'evalkit-workers/vitest.config.ts'), 'utf8'),
    /evalkit-workers\/\*\.worker\.ts/,
  )
  const agents = cli('init', '--agents')
  assert.equal(agents.run, 'npx vitest run --config evalkit-agents/vitest.config.ts')
  assert.match(
    readFileSync(join(dir, 'evalkit-agents/vitest.config.ts'), 'utf8'),
    /evalkit-agents\/\*\.worker\.ts/,
  )
  assert.match(
    readFileSync(join(dir, 'evalkit-agents/memory.worker.ts'), 'utf8'),
    /defineAgentSuite/,
  )
  const live = cli('init', '--live')
  assert.equal(live.run, 'npx evalkit run --live')
  assert.equal(
    readFileSync(join(dir, 'evalkit-live/model.ts'), 'utf8'),
    readFileSync(join(dir, 'evalkit-workers/model.ts'), 'utf8'),
  )
  assert.match(
    readFileSync(join(dir, 'evalkit-workers/agent.worker.ts'), 'utf8'),
    /@leitware\/evalkit\/cloudflare/,
  )
  console.log(
    'Installed package, CLI, skill, Workers and Agents starters and offline report passed',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
