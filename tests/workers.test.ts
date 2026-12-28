import { expect, it } from 'vitest'
import {
  inboxDecision,
  agentBudget,
  decisionIs,
  defineWorkerSuite,
  user,
  type Run,
  type Usage,
  type Decision,
} from '@leitware/evalkit/cloudflare'
import { compare } from '@leitware/evalkit'
import { price, traceModel } from '@leitware/evalkit/ai'
import { generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
const spec = {
  id: 'inbox.stop',
  name: 'Stops after a handoff',
  description: 'When support is needed, the agent privately requests help.',
  user: user.script('Help', 'Not sent'),
} as const
const metrics = { input: 100, output: 20, cachedInput: 40, hits: 0, usd: 0.0003 }
function inbox(usage: Usage = metrics) {
  return defineWorkerSuite({
    name: 'Inbox',
    tools: {},
    bindings: () => ({ token: 'never store this' }),
    state: () => ({}),
    createAgent:
      async ({ env, signal }) =>
      async (ctx): Promise<Decision> => {
        signal.throwIfAborted()
        const span = ctx.start('model', 'fixture', {})
        ctx.end(span, {}, 'ok', usage)
        if (!env.token) throw Error()
        return { action: 'handoff', reply: '', reason: 'Staff needed' }
      },
  })
}
it('keeps bindings private, ends on handoff and includes model evidence', async () => {
  const r = await inbox()
    .scenario({
      ...spec,
      expect: [decisionIs('handoff'), agentBudget({ calls: 1, usd: 0.0003, tokens: 120 })],
    })
    .run()
  expect(r.status).toBe('passed')
  expect(r.messages).toEqual([{ role: 'user', content: 'Help', id: 'm1' }])
  expect(r.grades.at(-1)?.evidence).toEqual(['s2'])
  expect(JSON.stringify(r)).not.toContain('never store this')
})
it('does not fabricate incoming messages for scheduled events', async () => {
  const suite = defineWorkerSuite({
    name: 'Scheduled',
    state: () => ({}),
    tools: {},
    bindings: () => ({}),
    createAgent: () => async (_, messages) => {
      expect(messages).toEqual([])
      return 'Time to stretch.'
    },
  })
  const r = await suite
    .scenario({ ...spec, user: user.scheduled('Stretch'), expect: [decisionIs('reply')] })
    .run()
  expect(r.status).toBe('passed')
  expect(r.messages).toEqual([{ role: 'assistant', content: 'Time to stretch.', id: 'm1' }])
})
it('distinguishes budget regressions and unmeasured costs', async () => {
  const run = (usage: Usage, limit: Parameters<typeof agentBudget>[0]) =>
    inbox(usage)
      .scenario({ ...spec, expect: [agentBudget(limit)] })
      .run()
  const expensive = await run(metrics, { usd: 0.0002 })
  expect(expensive.status).toBe('failed')
  expect(expensive.failures[0]?.message).toContain('exceeded')
  const unknown = await run({ ...metrics, usd: null }, { usd: 1 })
  expect(unknown.status).toBe('inconclusive')
  const incomplete = await run({ ...metrics, usd: null, incomplete: true }, { tokens: 150 })
  expect(incomplete.status).toBe('inconclusive')
  expect(() => agentBudget({ calls: -1 })).toThrow()
  const baseline: Run = {
    id: 'old',
    schemaVersion: 1,
    started: '',
    durationMs: 1,
    results: [expensive],
  }
  const cheaper = await run({ ...metrics, usd: 0.0001 }, { usd: 0.0002 })
  const diff = compare({ ...baseline, results: [cheaper, { ...expensive, id: 'other' }] }, baseline)
  expect(diff.matched).toBe(1)
  expect(diff.improved).toEqual(['inbox.stop#1'])
  expect(diff.usdDelta).toBeCloseTo(-0.0002, 8)
  expect(compare({ ...baseline, results: [unknown] }, baseline).usdDelta).toBeNull()
})
it('refuses invalid rates and incomplete token accounting', () => {
  const raw = {
    inputTokens: 100,
    outputTokens: undefined,
    inputTokenDetails: { cacheReadTokens: 40, noCacheTokens: 60, cacheWriteTokens: 0 },
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: undefined,
  }
  expect(price(raw)).toMatchObject({ incomplete: true, usd: null })
  expect(() => price(raw, { input: -1, cachedInput: 0, output: 1 })).toThrow()
})
it('traces SDK model failure without changing the error supplied to an adapter', async () => {
  const error = new Error('Transient failure')
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw error
    },
  })
  const s = defineWorkerSuite({
    name: 'Inbox',
    bindings: () => ({}),
    tools: {},
    state: () => ({}),
    createAgent: () => async (ctx) => {
      await expect(
        generateText({
          model: traceModel(ctx, model),
          prompt: 'private model input',
          maxRetries: 0,
        }),
      ).rejects.toBe(error)
      return 'Try later.'
    },
  })
  const r = await s
    .scenario({ ...spec, user: user.script('Help'), expect: [agentBudget({ usd: 1 })] })
    .run()
  expect(r.status).toBe('inconclusive')
  expect(r.usage.usd).toBeNull()
  expect(r.spans[1]?.status).toBe('error')
  expect(JSON.stringify(r)).not.toContain('private model input')
})
it('retains a selected workflow ID while rejecting private messages and ambiguous routing', () => {
  const routed = {
    action: 'workflow',
    workflowId: 'renewal',
    reply: '',
    reason: 'Renewal requested',
  } as const
  expect(inboxDecision(routed)).toEqual(routed)
  expect(() => inboxDecision({ ...routed, workflowId: '' })).toThrow(/ID/)
  expect(() => inboxDecision({ ...routed, action: 'handoff' })).toThrow(/workflow/)
  expect(() => inboxDecision({ action: 'handoff', reply: 'Staff required' })).toThrow(/empty reply/)
})
