import { expect, it } from 'vitest'
import { streamText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { traceModel } from '@leitware/evalkit/ai'
import { agentBudget, defineSuite, user, type Trace } from '@leitware/evalkit/cloudflare'

const finish = {
  type: 'finish',
  finishReason: { unified: 'stop', raw: undefined },
  usage: {
    inputTokens: { total: 100, noCache: 60, cacheRead: 40, cacheWrite: 0 },
    outputTokens: { total: 20, text: 15, reasoning: 5 },
  },
} as const
const rates = { input: 2, cachedInput: 0.5, output: 8 }
function evaluate(send: (ctx: Trace) => Promise<string>) {
  const suite = defineSuite({
    name: 'Streaming assistant',
    tools: {},
    state: () => ({}),
    createAgent: () => send,
  })
  return suite
    .scenario({
      id: 'stream.reply',
      name: 'Streams a short response',
      description: 'When a model streams, record the cost once.',
      user: user.script('Go'),
      expect: [agentBudget({ calls: 1, tokens: 120, usd: 0.0003 })],
    })
    .run()
}

it('measures a streamText response once without logging reasoning, raw data or prompts', async () => {
  const provider = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(out) {
          out.enqueue({ type: 'stream-start', warnings: [] })
          out.enqueue({ type: 'reasoning-start', id: 'r' })
          out.enqueue({ type: 'reasoning-delta', id: 'r', delta: 'private reasoning' })
          out.enqueue({ type: 'reasoning-end', id: 'r' })
          out.enqueue({ type: 'text-start', id: 't' })
          out.enqueue({ type: 'text-delta', id: 't', delta: 'Hel' })
          out.enqueue({ type: 'text-delta', id: 't', delta: 'lo' })
          out.enqueue({ type: 'text-end', id: 't' })
          out.enqueue(finish)
          out.close()
        },
      }),
      request: { body: 'private request' },
    }),
  })
  const r = await evaluate(async (ctx) => {
    const stream = streamText({
      model: traceModel(ctx, provider, rates),
      prompt: 'private prompt',
      maxRetries: 0,
    })
    let text = ''
    for await (const chunk of stream.textStream) text += chunk
    return text
  })
  expect(r.status).toBe('passed')
  expect(r.messages.at(-1)?.content).toBe('Hello')
  expect(r.usage).toEqual({ input: 100, cachedInput: 40, output: 20, hits: 0, usd: 0.0003 })
  expect(r.spans.filter((s) => s.type === 'model')).toMatchObject([
    {
      status: 'ok',
      output: { streaming: true, finish: 'stop', tools: [], firstTextMs: expect.any(Number) },
    },
  ])
  expect(JSON.stringify(r)).not.toContain('private')
})

it('forwards tool inputs and errors without putting them in the span or losing final usage', async () => {
  const tool = {
    type: 'tool-call',
    toolCallId: 'a',
    toolName: 'lookup',
    input: '"private data"',
  } as const
  const error = { type: 'error', error: new Error('private error') } as const
  const provider = new MockLanguageModelV4({
    doStream: async () => ({
      stream: new ReadableStream({
        start(out) {
          out.enqueue(tool)
          out.enqueue(error)
          out.enqueue(finish)
          out.close()
        },
      }),
    }),
  })
  const r = await evaluate(async (ctx) => {
    const { stream } = await traceModel(ctx, provider, rates).doStream({ prompt: [] })
    const reader = stream.getReader()
    expect((await reader.read()).value).toEqual(tool)
    expect((await reader.read()).value).toEqual(error)
    expect((await reader.read()).value).toEqual(finish)
    expect((await reader.read()).done).toBe(true)
    return 'Handled.'
  })
  expect(r.spans[1]).toMatchObject({ status: 'error', output: { tools: ['lookup'] } })
  expect(r.usage.usd).toBe(0.0003)
  expect(JSON.stringify(r)).not.toContain('private')
})

it.each(['cancel', 'missing finish', 'read error', 'start error'])(
  'reports incomplete usage on %s',
  async (mode) => {
    const failure = new Error('private detail')
    let cancelled: unknown
    const provider = new MockLanguageModelV4({
      doStream: async () => {
        if (mode === 'start error') throw failure
        return {
          stream: new ReadableStream({
            start(out) {
              if (mode === 'read error') out.error(failure)
              if (mode === 'missing finish') out.close()
            },
            cancel(reason) {
              cancelled = reason
            },
          }),
        }
      },
    })
    const r = await evaluate(async (ctx) => {
      const result = traceModel(ctx, provider, rates).doStream({ prompt: [] })
      if (mode === 'start error') await expect(result).rejects.toBe(failure)
      else {
        const reader = (await result).stream.getReader()
        if (mode === 'read error') await expect(reader.read()).rejects.toBe(failure)
        if (mode === 'cancel') await reader.cancel(failure)
        if (mode === 'missing finish') expect((await reader.read()).done).toBe(true)
      }
      return 'Handled.'
    })
    if (mode === 'cancel') expect(cancelled).toBe(failure)
    expect(r.status).toBe('inconclusive')
    expect(r.usage).toMatchObject({ incomplete: true, usd: null })
    expect(r.spans[1]?.status).toBe('error')
    expect(JSON.stringify(r)).not.toContain('private')
  },
)
