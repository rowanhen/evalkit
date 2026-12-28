import type { Run, Result } from './types.js'
import { sumUsage } from './usage.js'

export const key = (r: Result) => r.id + '#' + r.iteration
export const changes = [
  'regressed',
  'improved',
  'changed',
  'added',
  'removed',
  'unchanged',
] as const
export type Change = (typeof changes)[number]
export interface ComparisonRow {
  key: string
  name: string
  iteration: number
  change: Change
  before: Result['status'] | null
  after: Result['status'] | null
  reason: string
  usdDelta: number | null
}
export function compare(run: Run, baseline: Run) {
  const prior = new Map(baseline.results.map((r) => [key(r), r]))
  const current = new Map(run.results.map((r) => [key(r), r]))
  const rows: ComparisonRow[] = []
  for (const k of new Set([...current.keys(), ...prior.keys()])) {
    const before = prior.get(k),
      after = current.get(k)
    const item = (after ?? before)!
    const change: Change = !before
      ? 'added'
      : !after
        ? 'removed'
        : before.status === after.status
          ? 'unchanged'
          : before.status === 'passed'
            ? 'regressed'
            : after.status === 'passed'
              ? 'improved'
              : 'changed'
    const issue = after?.failures[0] ?? before?.failures[0]
    const reason = issue?.message.startsWith('Agent budget · ')
      ? 'Agent cost or usage · ' + issue.message.split(' — ').at(-1)
      : (issue?.message ?? item.description)
    rows.push({
      key: k,
      name: item.name,
      iteration: item.iteration,
      change,
      before: before?.status ?? null,
      after: after?.status ?? null,
      reason,
      usdDelta:
        before?.usage.usd == null || after?.usage.usd == null
          ? null
          : after.usage.usd - before.usage.usd,
    })
  }
  rows.sort((a, b) => changes.indexOf(a.change) - changes.indexOf(b.change))
  const keys = (label: Change) => rows.filter((r) => r.change === label).map((r) => r.key)
  const matched = rows.filter((row) => row.before && row.after)
  const usdDelta =
    matched.length && matched.every((row) => row.usdDelta !== null)
      ? matched.reduce((n, row) => n + row.usdDelta!, 0)
      : null
  return {
    matched: matched.length,
    usdDelta,
    baseline: baseline.id,
    current: run.id,
    rows,
    improved: keys('improved'),
    regressed: keys('regressed'),
    changed: keys('changed'),
    added: keys('added'),
    removed: keys('removed'),
    unchanged: keys('unchanged'),
  }
}

export function summary(run: Run) {
  const count = (status: Result['status']) => run.results.filter((r) => r.status === status).length
  return {
    run: run.id,
    fixturePricing: run.fixturePricing ?? false,
    modelCalls: run.results.some(
      (r) => r.usage.incomplete && !r.spans.some((s) => s.type === 'model'),
    )
      ? null
      : run.results.reduce(
          (count, r) => count + r.spans.filter((s) => s.type === 'model').length,
          0,
        ),
    total: run.results.length,
    passed: count('passed'),
    failed: count('failed'),
    errors: count('error'),
    inconclusive: count('inconclusive'),
    durationMs: run.durationMs,
    usage: sumUsage(run.results.map((r) => r.usage)),
  }
}
export function coverage(run: Run) {
  const tools = [...new Set(run.results.flatMap((r) => r.tools))]
  return tools.map((name) => {
    const spans = run.results.flatMap((r) =>
      r.spans.filter((s) => s.type === 'tool' && s.name === name),
    )
    return {
      name,
      calls: spans.length,
      ok: spans.filter((s) => s.status === 'ok').length,
      faults: spans.filter((s) => s.status === 'fault').length,
      errors: spans.filter((s) => s.status === 'error').length,
    }
  })
}
