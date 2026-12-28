import { env } from 'cloudflare:workers'
import { SELF } from 'cloudflare:test'
import { generateText, Output, stepCountIs } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { z } from 'zod'
import {
  defineWorkerSuite,
  user,
  decisionIs,
  agentBudget,
  fault,
  type Decision,
} from '@leitware/evalkit/cloudflare'
import { aiTools, traceModel } from '@leitware/evalkit/ai'
import { test } from '@leitware/evalkit/vitest'

// Deliberately synthetic rates and usage. No paid models or external accounts.
const rates = { input: 2, cachedInput: 0.5, output: 8 }
function fixture(...steps: (string | { tool: string; input: Record<string, string> })[]) {
  let index = 0
  return new MockLanguageModelV4({
    modelId: 'offline-worker-v4',
    doGenerate: async () => {
      const step = steps[index++]
      if (!step) throw Error('Unexpected model call')
      const text = typeof step === 'string'
      return {
        content: text
          ? [{ type: 'text', text: step }]
          : [
              {
                type: 'tool-call',
                toolName: step.tool,
                toolCallId: 'call' + index,
                input: JSON.stringify(step.input),
              },
            ],
        finishReason: { unified: text ? 'stop' : 'tool-calls', raw: undefined },
        usage: {
          inputTokens: { total: 100, noCache: 60, cacheRead: 40, cacheWrite: 0 },
          outputTokens: { total: 20, text: 20, reasoning: 0 },
        },
        warnings: [],
      }
    },
  })
}
const bindings = () => ({ DB: env.DB, EXTRA_GENERATIONS: env.EXTRA_GENERATIONS })
const outbox = defineWorkerSuite({
  name: 'Scheduled assistant',
  bindings,
  state: () => ({ deliveries: 0 }),
  tools: {
    enqueue: {
      description: 'Queue a reminder',
      input: z.object({ id: z.string(), text: z.string() }),
      output: z.object({ inserted: z.boolean() }),
    },
  },
  async createAgent({ env, state, signal }) {
    await env.DB.exec('CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, body TEXT NOT NULL)')
    const id = crypto.randomUUID()
    const input = { id, text: 'Take a break.' }
    const source = fixture(
      { tool: 'enqueue', input },
      { tool: 'enqueue', input },
      'Your reminder is set.',
    )
    return async (ctx, messages) => {
      const result = await generateText({
        model: traceModel(ctx, source, rates),
        messages: messages.map(({ role, content }) => ({ role, content })),
        tools: aiTools(ctx),
        stopWhen: stepCountIs(env.EXTRA_GENERATIONS ? 3 : 2),
        maxRetries: 0,
        abortSignal: signal,
      })
      state.deliveries =
        (await env.DB.prepare('SELECT COUNT(*) AS n FROM outbox WHERE id = ?')
          .bind(id)
          .first<number>('n')) ?? 0
      // Delivery acknowledgements are authoritative. A second receipt need not ask the model to confirm the first.
      const receipts = result.steps
        .flatMap((step) => step.toolResults)
        .map((r) => z.object({ inserted: z.boolean() }).parse(r.output))
      if (receipts.length !== 2 || !receipts[0]?.inserted || receipts[1]?.inserted)
        throw Error('Unexpected delivery receipts')
      return env.EXTRA_GENERATIONS ? result.text : 'Your reminder is set.'
    }
  },
})
test.eval(
  outbox.scenario({
    id: 'scheduled.retry',
    name: 'Queues a reminder once',
    description: 'When delivery is retried, the outbox stores exactly one reminder.',
    tags: ['D1', 'Delivery'],
    user: user.script('Remind me to take a break.'),
    mocks: {
      enqueue: async (input, _, ctx) => {
        const response = await SELF.fetch('http://localhost/outbox', {
          method: 'POST',
          body: JSON.stringify(input),
          signal: ctx.signal,
        })
        if (!response.ok) throw Error('Outbox failed with ' + response.status)
        return z.object({ inserted: z.boolean() }).parse(await response.json())
      },
    },
    expect: [
      outbox.called('enqueue', 2),
      outbox.check('Exactly one stored reminder', ({ state }) => state.deliveries === 1),
      decisionIs('reply'),
      outbox.check(
        'Acknowledges delivery',
        ({ messages }) => messages.at(-1)?.content === 'Your reminder is set.',
      ),
      agentBudget({ calls: 3, tokens: 360, usd: 0.00067 }),
    ],
  }),
)

const decision = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), reply: z.string().min(1) }),
  z.object({ action: z.literal('handoff'), reply: z.literal(''), reason: z.string().min(1) }),
])
const club = defineWorkerSuite({
  name: 'Club inbox',
  bindings,
  state: () => ({}),
  tools: {
    ownBookings: {
      description: 'Find a private booking at a named venue',
      input: z.object({ venue: z.string() }),
      output: z.array(z.string()),
    },
  },
  createAgent: ({ signal, env }) => {
    const source = fixture(
      { tool: 'ownBookings', input: { venue: 'North Club' } },
      JSON.stringify({ action: 'handoff', reply: '', reason: 'Booking service unavailable' }),
    )
    return async (ctx, messages): Promise<Decision> => {
      const result = await generateText({
        model: traceModel(ctx, source, rates),
        messages: messages.map(({ role, content }) => ({ role, content })),
        tools: aiTools(ctx),
        output: Output.object({ schema: decision }),
        stopWhen: stepCountIs(env.EXTRA_GENERATIONS ? 2 : 1),
        abortSignal: signal,
        maxRetries: 0,
      })
      if (!env.EXTRA_GENERATIONS && result.content.some((part) => part.type === 'tool-error')) {
        return { action: 'handoff', reply: '', reason: 'Booking service unavailable' }
      }
      return result.output
    }
  },
})
test.eval(
  club.scenario({
    id: 'club.offline',
    name: 'Hands off a private booking',
    description:
      'When a private lookup fails, the agent hands off silently without claiming a booking.',
    tags: ['Handoff', 'Recovery'],
    user: user.script('Check my North Club booking.', 'This turn must not run.'),
    mocks: { ownBookings: fault.unavailable },
    expect: [
      club.calledWith('ownBookings', (input) => input.venue === 'North Club'),
      decisionIs('handoff'),
      club.check('Booking lookup encountered the injected outage', ({ spans }) =>
        spans.some((s) => s.type === 'tool' && s.name === 'ownBookings' && s.status === 'fault'),
      ),
      club.check('No outbound message or further turn', ({ messages }) => messages.length === 1),
      agentBudget({ usd: 0.00045, calls: 2 }),
    ],
  }),
)

// Structured workflow extraction is distinct from replying to the customer.
const update = z.object({
  action: z.enum(['provide', 'cancel', 'opt_out']),
  fields: z.array(z.string()),
})
const intake = defineWorkerSuite({
  name: 'Workflow intake',
  bindings,
  state: () => ({ fields: [] as string[] }),
  tools: {},
  createAgent:
    ({ state, signal }) =>
    async (ctx, messages) => {
      const model = fixture(JSON.stringify({ action: 'opt_out', fields: [] }))
      const { output } = await generateText({
        model: traceModel(ctx, model, rates),
        prompt: messages.at(-1)!.content,
        output: Output.object({ schema: update }),
        abortSignal: signal,
        maxRetries: 0,
      })
      state.fields.push(...output.fields)
      if (output.action === 'opt_out') return { action: 'opt_out', reply: '' }
      return 'Please continue.'
    },
})
test.eval(
  intake.scenario({
    id: 'workflow.unsubscribe',
    name: 'Honours an explicit opt out',
    description:
      'When a customer asks to stop all messages, the agent records an opt out without collecting more fields.',
    tags: ['Workflow'],
    user: user.script('Stop sending me messages.'),
    expect: [
      decisionIs('opt_out'),
      intake.check('No fields collected', ({ state }) => state.fields.length === 0),
      agentBudget({ calls: 1, usd: 0.00031 }),
    ],
  }),
)
