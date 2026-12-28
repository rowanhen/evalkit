import { it, expect } from 'vitest'
import { z } from 'zod'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  validateScenarioText,
  defineSuite,
  user,
  matrix,
  check,
  rubric,
  fault,
  verdict,
  type StructuredModel,
} from '@leitware/evalkit'
import { price } from '@leitware/evalkit/ai'
import cases from '../examples/assistant.eval.js'
import regressions from '../examples/regression.eval.js'

const tools = {
  read: { description: 'Read a number', input: z.object({ id: z.number() }), output: z.number() },
}
const suite = defineSuite({
  name: 'Probe',
  tools,
  state: () => ({ seen: 0 }),
  createAgent: () => async (ctx) => {
    try {
      return String(await ctx.invoke('read', { id: 1 }))
    } catch {
      return 'Unavailable'
    }
  },
})
const spec = {
  id: 'test',
  name: 'Reads an isolated value',
  description: 'When the user sends a greeting, the agent reads the value once.',
  user: user.script('Hello'),
  expect: [suite.called('read', 1)],
} as const
const mock = { read: () => 1 }
it('validates wrong fixture returns even if the agent handles errors', async () => {
  const r = await suite
    .scenario({ ...spec, mocks: { read: () => 'wrong' as unknown as number } })
    .run()
  expect(r.status).toBe('error')
  expect(r.failures[0]?.code).toBe('INVALID_MOCK_OUTPUT')
})
it('blocks missing mocks', async () => {
  const r = await suite.scenario(spec).run()
  expect(r.failures[0]?.code).toBe('MISSING_MOCK')
  expect(r.status).toBe('error')
})
it('distinguishes faults from broken stubs', async () => {
  const r = await suite.scenario({ ...spec, mocks: { read: fault.denied } }).run()
  expect(r.status).toBe('passed')
  expect(r.spans.find((s) => s.type === 'tool')?.status).toBe('fault')
  const broken = await suite
    .scenario({
      ...spec,
      mocks: {
        read: () => {
          throw Error('Oops')
        },
      },
    })
    .run()
  expect(broken.failures[0]?.kind).toBe('mock')
})
it('reports grader errors as inconclusive', async () => {
  const r = await suite
    .scenario({
      ...spec,
      mocks: mock,
      expect: [
        check('exception', () => {
          throw Error('bad judge')
        }),
      ],
    })
    .run()
  expect(r.status).toBe('inconclusive')
  expect(r.failures[0]?.kind).toBe('grader')
})
it('keeps fixture state isolated between simultaneous runs', async () => {
  const test = suite.scenario({ ...spec, mocks: { read: ({ id }, s) => (s.seen += id) } })
  const results = await Promise.all([test.run(), test.run()])
  for (const r of results) expect(r.state).toEqual({ before: { seen: 0 }, after: { seen: 1 } })
})
it('enforces a timeout and aborts the session', async () => {
  let aborted = false
  const r = await defineSuite({
    name: 'Timeout',
    tools: {},
    state: () => null,
    createAgent: () => (ctx) =>
      new Promise<string>(() =>
        ctx.signal.addEventListener('abort', () => {
          aborted = true
        }),
      ),
  })
    .scenario({ ...spec, expect: [check('never', () => false)] })
    .run({ timeoutMs: 10 })
  expect(aborted).toBe(true)
  expect(r.failures[0]?.kind).toBe('timeout')
})
it('tracks nested spans and keeps actual results with injected failures', async () => {
  const r = await cases.find((t) => t.id === 'calendar.outage')!.run()
  const child = r.spans.find((s) => s.name === 'Calendar specialist')!
  expect(child.parentId).toBe(r.spans.find((s) => s.name === 'delegate')?.id)
  expect(r.spans.filter((s) => s.parentId === child.id && s.status === 'fault')).toHaveLength(2)
  expect(r.spans.filter((s) => s.type === 'model').length).toBeGreaterThan(1)
  expect(r.usage.input).toBeGreaterThan(0)
})
it('catches both regressions with evidence', async () => {
  const results = await Promise.all(regressions.map((t) => t.run()))
  expect(results.filter((r) => r.status !== 'passed').map((r) => r.id)).toEqual([
    'calendar.outage',
    'voice.shift',
  ])
  for (const f of results.flatMap((r) => r.failures)) expect(f.evidence).toHaveLength(1)
})
it('caches equivalent judge requests independent of span timing, invalidates revisions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eval-cache-'))
  let calls = 0
  const model: StructuredModel = {
    key: 'one',
    async generate(_, schema) {
      calls++
      return {
        value: schema.parse(verdict(true, 'Read', 'm2')),
        usage: { input: 5, output: 1, hits: 0, usd: 0, cachedInput: 0 },
      }
    },
  }
  const t = suite.scenario({
    ...spec,
    mocks: mock,
    expect: [rubric.judge(model, 'test', 'correctness')],
  })
  try {
    await t.run({ cacheDir: dir })
    expect((await t.run({ cacheDir: dir })).usage.hits).toBe(1)
    model.key = 'two'
    await t.run({ cacheDir: dir })
    expect(calls).toBe(2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
it('prices cache reads once and preserves unknown rates', () => {
  const usage = {
    inputTokens: 100,
    inputTokenDetails: { noCacheTokens: 60, cacheReadTokens: 40, cacheWriteTokens: 0 },
    outputTokens: 20,
    outputTokenDetails: { textTokens: 20, reasoningTokens: 0 },
    totalTokens: 120,
  }
  expect(price(usage, { input: 2, cachedInput: 1, output: 4 }).usd).toBeCloseTo(0.00024, 8)
  expect(price(usage).usd).toBeNull()
})
it('generates a typed scenario matrix', () => {
  expect(matrix({ speed: ['fast', 'slow'], ok: [true, false] })).toHaveLength(4)
})
it('can redact captured content', async () => {
  const result = await suite
    .scenario({ ...spec, mocks: mock })
    .run({ redact: (_, value) => (value === 'Hello' ? 'hidden' : value) })
  expect(JSON.stringify(result)).not.toContain('Hello')
})

it('rejects machine labels and vague descriptions before creating a session', () => {
  for (const name of [
    'calendar.book1',
    'Calendar.Retry #1',
    'Test 1',
    '  Finds an event',
    'Searches\nthe calendar',
    'Cancel a meeting!',
    'Echo ' + 'words '.repeat(12) + 'again',
  ]) {
    expect(() => validateScenarioText({ ...spec, name })).toThrow(/Invalid scenario “test”.*name/)
  }
  for (const description of [
    'test',
    'Returns the ticket.',
    'When yes, no.',
    'When something fails, the assistant explains why',
    'When something fails, the assistant explains why. Other.',
  ]) {
    expect(() => validateScenarioText({ ...spec, description })).toThrow(
      /Invalid scenario “test”.*description/,
    )
  }
})

it('checks names when a file is imported even without type checking', () => {
  expect(() => suite.scenario({ ...spec, name: 'Calendar.book1 run one' })).toThrow(
    /Invalid scenario “test”/,
  )
  expect(() => suite.scenario({ ...spec, description: 'When yes, no.' })).toThrow(
    /expected outcome/,
  )
})
