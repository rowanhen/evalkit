import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { aiModel } from '@leitware/evalkit/ai'
import { kvCache, defineSuite, user, rubric } from '@leitware/evalkit/cloudflare'
import { MockLanguageModelV4 } from 'ai/test'

it('reuses a structured judge reply through a local KV namespace', async () => {
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [
        { type: 'text', text: JSON.stringify({ pass: true, reason: 'Greeted', evidence: ['m2'] }) },
      ],
      finishReason: { unified: 'stop', raw: 'stop' },
      warnings: [],
      usage: {
        inputTokens: { total: 2, noCache: 2, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
    },
  })
  const scenario = defineSuite({
    name: 'Local KV',
    tools: {},
    state: () => ({}),
    createAgent: () => async () => 'Hi',
  }).scenario({
    id: 'kv.greeting',
    name: 'Greets the user',
    description: 'When the user arrives, the assistant says hello.',
    user: user.script('Hello'),
    expect: [rubric.judge(aiModel(model, 'worker-fixture-v1'), 'Friendly', 'Greets the user')],
  })
  const cache = kvCache(env.EVAL_CACHE)
  const first = await scenario.run({ cache })
  const second = await scenario.run({ cache })
  expect(first.status).toBe('passed')
  expect(second.usage.hits).toBe(1)
  expect(model.doGenerateCalls).toHaveLength(1)
})
