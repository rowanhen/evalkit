import { randomUUID } from 'node:crypto'
import { mkdir, writeFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Reporter, TestCase } from 'vitest/node'
import type { Result, Run } from './types.js'
import { writeReport } from './report.js'
import { summary } from './results.js'

/** Runs on the Vitest host. Only explicitly registered evaluations contribute records. */
export function evalReporter({
  dir = '.evalkit',
  fixturePricing = false,
}: { dir?: string; fixturePricing?: boolean } = {}): Reporter {
  let started = '',
    start = 0
  const tests = new Map<string, Result>()
  return {
    onTestRunStart() {
      tests.clear()
      started = new Date().toISOString()
      start = performance.now()
    },
    onTestCaseResult(test: TestCase) {
      const meta: unknown = test.meta()
      if (
        meta &&
        typeof meta === 'object' &&
        'evalkitResult' in meta &&
        typeof meta.evalkitResult === 'string'
      ) {
        const result: Result = JSON.parse(meta.evalkitResult)
        if (result.schemaVersion !== 1) throw Error('Unknown Evalkit result format')
        tests.set(test.id, result)
      }
    },
    async onTestRunEnd() {
      if (!tests.size) return
      const results = [...tests.values()]
      const order = results.map((r) => r.id)
      if (new Set(order).size !== order.length)
        throw Error('Use unique Evalkit IDs in the Vitest run')
      const id = started.replace(/[:.]/g, '_') + '-' + randomUUID().slice(0, 8)
      const path = join(dir, 'runs', id)
      const manifest = {
        id,
        started,
        fixturePricing,
        schemaVersion: 1 as const,
        durationMs: Math.round(performance.now() - start),
        order,
        sourceCheckout: import.meta.url === pathToFileURL(resolve('dist/reporter.js')).href,
      }
      const run: Run = { ...manifest, results }
      await mkdir(path, { recursive: true, mode: 0o700 })
      const report = join(path, 'report.html')
      await writeFile(join(path, 'manifest.json'), JSON.stringify(manifest))
      await writeFile(
        join(path, 'results.jsonl'),
        results.map((r) => JSON.stringify(r)).join('\n') + '\n',
        { mode: 0o600 },
      )
      await writeReport(run, report)
      const latest = join(dir, 'latest.json')
      await writeFile(latest + id, JSON.stringify({ id }))
      await rename(latest + id, latest)
      const stats = summary(run)
      const cost =
        stats.usage.usd === null
          ? 'unpriced'
          : '$' + stats.usage.usd.toFixed(5) + (fixturePricing ? ' fixture cost' : ' est. cost')
      console.log(
        'Evalkit · ' +
          stats.passed +
          '/' +
          stats.total +
          ' passed · ' +
          (stats.modelCalls === null
            ? 'model counts unavailable'
            : stats.modelCalls + ' model calls') +
          ' · ' +
          cost +
          ' · ' +
          report,
      )
    },
  }
}
