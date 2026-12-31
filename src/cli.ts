#!/usr/bin/env node
import { parseArgs, inspect } from 'node:util'
import { mkdir, readFile, writeFile, appendFile, rename, readdir, copyFile } from 'node:fs/promises'
import { constants, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tsImport } from 'tsx/esm/api'
import type { LiveModelFactory, LiveProvider } from './ai.js'
import {
  compare,
  summary,
  coverage,
  writeReport,
  type Evaluation,
  type Result,
  type Run,
} from './index.js'

const help = `evalkit · Local agent evaluations

  init [--workers | --agents | --live] [--skill]  Create a starter and optional skill
  skill                                  Install the project skill only
  list [file...]                         Discover scenarios (default evals/**/*.eval.ts)
  describe ID [file...]                  Show intent, mocks and checks
  run [file...] [--id ID] [--tag TAG] [--failed] [--repeat N] [--concurrency N]
                [--timeout MS] [--no-cache] [--against RUN] [--out FILE]
  summary | failures | coverage          Query the latest run
  inspect ID [--section SECTION]         messages, spans, tools, grades, state, usage, failures
  history                                List saved runs
  baseline save                          Save the selected run as baseline
  compare [--against RUN]                Compare with baseline or a run ID
  report [--out FILE] [--against RUN]    Rebuild a portable report

  --live       Use evalkit-live/ factories for list, describe or run (paid model requests on run)
  --version    Show the installed version
  --json       Emit one JSON value        --dir DIR     Storage (default .evalkit)
  --run RUN    Read a saved run           --iteration N Select a repetition

Exit codes: 0 success, 1 failed checks, 2 error or inconclusive result.
Only load trusted scenario files. They run as local code.`
const string = { type: 'string' } as const
const bool = { type: 'boolean' } as const
function positive(raw: string | undefined, defaultValue: number) {
  const n = raw === undefined ? defaultValue : Number(raw)
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647)
    throw Error('Expected a positive integer, got ' + raw)
  return n
}
const fmt = (x: unknown) => JSON.stringify(x)
async function main() {
  const {
    values: v,
    positionals: [command, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      json: bool,
      help: bool,
      version: { ...bool, short: 'v' },
      skill: bool,
      workers: bool,
      agents: bool,
      live: bool,
      dir: string,
      run: string,
      id: string,
      tag: string,
      section: string,
      iteration: string,
      repeat: string,
      concurrency: string,
      timeout: string,
      against: string,
      failed: bool,
      'no-cache': bool,
      out: string,
    },
  })
  const dir = v.dir ?? '.evalkit',
    runs = join(dir, 'runs')
  const emit = (data: unknown, plain?: string) =>
    console.log(
      v.json
        ? fmt(data)
        : (plain ??
            inspect(data, { depth: null, colors: !!process.stdout.isTTY, maxArrayLength: null })),
    )
  const latest = join(dir, 'latest.json')
  const pointer = async (path: string) => String(JSON.parse(await readFile(path, 'utf8')).id)
  async function load(id?: string): Promise<Run> {
    id = id ?? (await pointer(latest))
    if (!/^[0-9T_Z-]+-[a-f0-9]{8}$/.test(id)) throw Error('Invalid run ID: ' + id)
    const path = join(runs, id)
    const manifest = JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8'))
    if (manifest.schemaVersion !== 1) throw Error('Unsupported run format')
    const results = (await readFile(join(path, 'results.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((row) => JSON.parse(row) as Result)
    return {
      ...manifest,
      results: results.sort(
        (a, b) =>
          manifest.order.indexOf(a.id) - manifest.order.indexOf(b.id) || a.iteration - b.iteration,
      ),
    }
  }
  if (v.version || command === 'version') {
    const { version } = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    )
    if (typeof version !== 'string') throw Error('Missing Evalkit package version')
    return emit({ version }, version)
  }
  if (v.help || !command || command === 'help') return emit({ help }, help)
  if (v.live && !['init', 'list', 'describe', 'run'].includes(command))
    throw Error('Use --live with init, list, describe or run.')
  if (v.agents && (command !== 'init' || v.live || v.workers))
    throw Error('Use init --agents for the standalone Cloudflare Agents SDK starter.')
  if (v.workers && v.live && command === 'init')
    throw Error('Use init --workers for both Worker modes, or init --live for Node.js.')
  if (v.workers && command !== 'init')
    throw Error('Run Worker scenarios with Vitest or node evalkit-workers/demo.mjs --live.')
  if (command === 'skill' || command === 'init') {
    const created: string[] = []
    if (command === 'init' && (v.workers || v.agents)) {
      const source = v.agents ? 'workers/agents' : 'workers'
      const target = v.agents ? 'evalkit-agents' : 'evalkit-workers'
      await mkdir(target)
      const files = v.agents
        ? ['entry.ts', 'memory.worker.ts', 'vitest.config.ts', 'tsconfig.json']
        : [
            'agent.worker.ts',
            'model.ts',
            'runtime.ts',
            'vitest.live.config.ts',
            'entry.ts',
            'vitest.config.ts',
            'tsconfig.json',
            'cache.worker.ts',
            'demo.mjs',
          ]
      for (const name of files) {
        const dest = join(target, name)
        const template = await readFile(
          new URL('../' + source + '/' + name, import.meta.url),
          'utf8',
        )
        await writeFile(
          dest,
          template.replaceAll(source + '/*.worker.ts', target + '/*.worker.ts'),
          {
            flag: 'wx',
          },
        )
        created.push(dest)
      }
    } else if (command === 'init' && v.live) {
      await mkdir('evalkit-live')
      for (const [source, target] of [
        ['workers/model.ts', 'evalkit-live/model.ts'],
        ['examples/live-starter.eval.ts', 'evalkit-live/starter.eval.ts'],
      ] as const) {
        await copyFile(new URL('../' + source, import.meta.url), target, constants.COPYFILE_EXCL)
        created.push(target)
      }
    } else if (command === 'init') {
      await mkdir('evals', { recursive: true })
      await writeFile(
        'evals/starter.eval.ts',
        `import {defineSuite,user} from '@leitware/evalkit'

const suite=defineSuite({
  name:'Starter', tools:{}, state:()=>({}),
  createAgent:()=>async (_ctx,messages)=>'Echo: '+messages.at(-1)?.content
})

export default [suite.scenario({
  id:'echo',name:'Echoes a greeting',description:'When the user says hello, the assistant repeats the greeting.',
  user:user.script('Hello'), expect:[suite.check('Echoes input',({messages})=>messages.at(-1)?.content==='Echo: Hello')]
})]
`,
        { flag: 'wx' },
      )
      created.push('evals/starter.eval.ts')
    }
    if (command === 'skill' || v.skill) {
      const path = '.agents/skills/evalkit'
      await mkdir(path, { recursive: true })
      await copyFile(
        new URL('../skills/evalkit/SKILL.md', import.meta.url),
        join(path, 'SKILL.md'),
        constants.COPYFILE_EXCL,
      )
      created.push(path + '/SKILL.md')
    }
    return emit({
      created,
      ...(command === 'init' && (v.workers || v.agents)
        ? {
            devDependencies: [
              ...(v.agents ? ['agents@^0.39.0'] : ['ai@^7.0.187']),
              'zod@4',
              'vitest@5',
              '@cloudflare/vitest-plugin@1',
              '@cloudflare/workers-types',
              '@types/node',
              'typescript',
            ],
            ...(v.agents
              ? { run: 'npx vitest run --config evalkit-agents/vitest.config.ts' }
              : {
                  run: 'npx vitest run --config evalkit-workers/vitest.config.ts',
                  demo: 'node evalkit-workers/demo.mjs',
                  live: 'node evalkit-workers/demo.mjs --live',
                }),
          }
        : v.live
          ? { devDependencies: ['ai@^7.0.187'], run: 'npx evalkit run --live' }
          : {}),
    })
  }
  if (command === 'history') return emit((await readdir(runs)).sort().reverse())
  if (['run', 'list', 'describe'].includes(command)) {
    const target = command === 'describe' ? args.shift() : v.id
    const folder = v.live ? 'evalkit-live' : 'evals'
    if (v.live && !existsSync(folder) && (!args.length || command === 'run'))
      throw Error('Run evalkit init --live first to create the Node.js starter in evalkit-live/.')
    const files = args.length
      ? args
      : (await readdir(folder, { recursive: true }))
          .filter((f) => f.endsWith('.eval.ts'))
          .sort()
          .map((f) => join(folder, f))
    let createModel: LiveModelFactory = () => {
      throw Error('Create the live model inside createAgent so listing scenarios stays offline.')
    }
    let redact: ((key: string, value: unknown) => unknown) | undefined
    if (v.live && command === 'run') {
      const { liveSettings, redactKey } = await import('./ai.js')
      const config = await tsImport(
        pathToFileURL(resolve(folder, 'model.ts')).href,
        import.meta.url,
      )
      const provider: LiveProvider = config.provider ?? config.default?.provider
      if (typeof provider?.createModel !== 'function')
        throw Error('Export a provider with createModel from evalkit-live/model.ts.')
      const { modelId, apiKey } = liveSettings(provider, process.env)
      createModel = () => provider.createModel(modelId, apiKey)
      redact = redactKey(apiKey)
      console.error('Live evals · ' + modelId + ' · provider charges may apply')
    }
    const tests: Evaluation[] = []
    for (const file of files) {
      const mod = await tsImport(pathToFileURL(resolve(file)).href, import.meta.url)
      const entry = mod.default?.default ?? mod.default
      if (v.live && typeof entry !== 'function')
        throw Error(
          file + ' must default-export a scenario factory accepting createModel for --live.',
        )
      const items = v.live ? await entry(createModel) : entry
      if (!Array.isArray(items) || items.some((t) => typeof t?.run !== 'function'))
        throw Error(
          file +
            (v.live
              ? ' must return an array of scenarios'
              : ' must default-export an array of scenarios'),
        )
      tests.push(...items)
    }
    if (new Set(tests.map((t) => t.id)).size !== tests.length) throw Error('Duplicate scenario IDs')
    const failed = v.failed
      ? new Set((await load(v.run)).results.filter((r) => r.status !== 'passed').map((r) => r.id))
      : undefined
    const selected = tests.filter(
      (t) =>
        (!target || target === t.id) &&
        (!v.tag || t.tags.includes(v.tag)) &&
        (!failed || failed.has(t.id)),
    )
    if (!selected.length) throw Error('No matching scenarios')
    if (command === 'list')
      return emit(
        selected.map(({ id, name, tags }) => ({ id, name, tags })),
        selected.map((t) => t.id.padEnd(26) + t.name).join('\n'),
      )
    if (command === 'describe') {
      if (!target) throw Error('Expected an ID')
      const { run: _, ...definition } = selected[0]!
      return emit(definition)
    }
    const baseline = v.against ? await load(v.against) : undefined
    const repeat = positive(v.repeat, 1),
      concurrency = positive(v.concurrency, v.live ? 1 : 4),
      timeoutMs = positive(v.timeout, 60000)
    const start = performance.now(),
      started = new Date().toISOString(),
      id = started.replace(/[:.]/g, '_') + '-' + randomUUID().slice(0, 8)
    const path = join(runs, id)
    await mkdir(path, { recursive: true, mode: 0o700 })
    const manifest = {
      schemaVersion: 1 as const,
      sourceCheckout: import.meta.url === pathToFileURL(resolve('dist/cli.js')).href,
      id,
      started,
      order: selected.map((t) => t.id),
      durationMs: 0,
    }
    const save = () => writeFile(join(path, 'manifest.json'), fmt(manifest))
    await save()
    const output = join(path, 'results.jsonl')
    await writeFile(output, '', { mode: 0o600 })
    const count = selected.length * repeat
    const results: Result[] = []
    let next = 0,
      writes = Promise.resolve()
    if (!v.json) console.log('\n  EVALKIT   ' + count + ' evaluations   ·   ' + id + '\n')
    const worker = async () => {
      while (next < count) {
        const index = next++
        const test = selected[Math.floor(index / repeat)]!
        const result = await test.run({
          iteration: (index % repeat) + 1,
          timeoutMs,
          cacheDir: v.live || v['no-cache'] ? false : join(dir, 'cache'),
          ...(redact ? { redact } : {}),
        })
        results[index] = result
        writes = writes.then(() => appendFile(output, fmt(result) + '\n'))
        await writes
        if (!v.json) {
          const ok = result.status === 'passed',
            color = process.stdout.isTTY && !process.env.NO_COLOR
          const label = result.status.toUpperCase().padEnd(12)
          console.log(
            '  ' +
              (color ? '\x1b[' + (ok ? 32 : 31) + 'm' + label + '\x1b[0m' : label) +
              result.id.padEnd(30) +
              result.durationMs +
              ' ms',
          )
          for (const f of result.failures)
            console.log('              ' + f.code + '  ' + f.message + '  ' + f.evidence.join(' '))
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker))
    manifest.durationMs = Math.round(performance.now() - start)
    await save()
    const run: Run = { ...manifest, results }
    const report = v.out ?? join(path, 'report.html')
    await writeReport(run, report, baseline)
    await writeFile(latest + id, fmt({ id }))
    await rename(latest + id, latest)
    const s = summary(run)
    emit(
      { ...s, report, ...(baseline ? { comparison: compare(run, baseline) } : {}) },
      '\n  ' +
        s.passed +
        '/' +
        s.total +
        ' passed   ·   ' +
        s.durationMs +
        ' ms   ·   ' +
        s.usage.hits +
        ' cache hits   ·   ' +
        (s.usage.usd === null ? 'unpriced' : '$' + s.usage.usd.toFixed(5)) +
        '\n  ' +
        report +
        '\n',
    )
    process.exitCode = s.errors || s.inconclusive ? 2 : s.failed ? 1 : 0
    return
  }
  if (
    !['summary', 'coverage', 'failures', 'inspect', 'baseline', 'compare', 'report'].includes(
      command,
    )
  )
    throw Error('Unknown command. Run evalkit --help')
  const run = await load(v.run)
  switch (command) {
    case 'summary':
      return emit(summary(run))
    case 'coverage':
      return emit(coverage(run))
    case 'failures':
      return emit(
        run.results
          .filter((r) => r.status !== 'passed')
          .map(({ id, name, iteration, status, failures }) => ({
            id,
            name,
            iteration,
            status,
            failures,
          })),
      )
    case 'inspect': {
      const r = run.results.find(
        (r) => r.id === args[0] && r.iteration === positive(v.iteration, 1),
      )
      if (!r) throw Error('Scenario or iteration missing from run')
      const section = v.section
      if (!section) return emit(r)
      if (section === 'tools') return emit(r.spans.filter((s) => s.type === 'tool'))
      if (
        section === 'messages' ||
        section === 'spans' ||
        section === 'grades' ||
        section === 'state' ||
        section === 'usage' ||
        section === 'failures'
      )
        return emit(r[section])
      throw Error('Unknown section')
    }
    case 'baseline':
      if (args[0] !== 'save') throw Error('Expected baseline save')
      await writeFile(join(dir, 'baseline.json'), fmt({ id: run.id }))
      return emit({ baseline: run.id })
    case 'compare': {
      const diff = compare(
        run,
        await load(v.against ?? (await pointer(join(dir, 'baseline.json')))),
      )
      return emit(
        diff,
        diff.rows
          .map(
            (row) =>
              row.change.padEnd(11) +
              row.name +
              '  ·  ' +
              (row.before ?? '—') +
              ' → ' +
              (row.after ?? '—') +
              (row.usdDelta
                ? '  ·  ' + (row.usdDelta < 0 ? '−' : '+') + '$' + Math.abs(row.usdDelta).toFixed(6)
                : '') +
              '\n             ' +
              row.reason,
          )
          .join('\n'),
      )
    }
    case 'report': {
      const report = v.out ?? join(runs, run.id, 'report.html')
      await writeReport(run, report, v.against ? await load(v.against) : undefined)
      return emit({ report }, report)
    }
  }
}
main().catch((e: unknown) => {
  const error = e instanceof Error ? e.message : String(e)
  if (process.argv.includes('--json')) console.log(fmt({ error }))
  else console.error('evalkit: ' + error)
  process.exitCode = 2
})
