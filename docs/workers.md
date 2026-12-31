# Test a Cloudflare Worker with the AI SDK

The [quick start](../README.md#try-the-workers-demo) creates `evalkit-workers/` alongside your app. It leaves your Wrangler and Vitest configuration alone. If you already run Worker tests, you can [use your existing suite](#use-an-existing-vitest-suite).

Run the demo offline first, then [switch to your own AI SDK model](live.md#cloudflare-workers) with `node evalkit-workers/demo.mjs --live`.

## Add a scenario to the starter

Suppose your support agent checks order status. If the lookup times out, the agent should tell the customer to try again without making a second model call.

Append this example to `evalkit-workers/agent.worker.ts`. It uses the file’s existing imports, local bindings, and `fixture` helper. The offline fixture tells the AI SDK to call `lookupOrder`. In live mode your model chooses whether to call it. In both modes the tool times out.

```ts
const orders = defineWorkerSuite({
  name: 'Order support',
  bindings,
  state: () => ({}),
  tools: {
    lookupOrder: {
      description: 'Look up an order by ID',
      input: z.object({ id: z.string() }),
      output: z.object({ status: z.string() }),
    },
  },
  createAgent: ({ signal }) => async (ctx, messages) => {
    const model = modelFor(() => fixture({ tool: 'lookupOrder', input: { id: 'A12' } }))
    const result = await generateText({
      model: traceModel(ctx, model, rates),
      system: 'Use the order lookup tool to check the status of the requested order.',
      messages: messages.map(({ role, content }) => ({ role, content })),
      tools: aiTools(ctx),
      maxRetries: 0,
      abortSignal: signal,
    })
    if (result.content.some(part => part.type === 'tool-error')) {
      return 'I couldn’t check your order. Please try again later.'
    }
    return result.text
  },
})

test.eval(orders.scenario({
  id: 'orders.timeout',
  name: 'Explains an order lookup timeout',
  description: 'When the order lookup times out, the agent asks the customer to try again.',
  user: user.script('Where is order A12?'),
  mocks: { lookupOrder: fault.timeout },
  expect: [
    orders.calledWith('lookupOrder', input => input.id === 'A12'),
    orders.check('Offers a retry', ({ messages }) =>
      messages.at(-1)?.content.includes('try again') === true),
    agentBudget({ calls: 1 }),
  ],
}), evalOptions)
```

Run just that scenario and inspect the tool call.

```sh
npx vitest run --config evalkit-workers/vitest.config.ts -t "order lookup timeout"
npx evalkit inspect orders.timeout --section tools
```

You should see a passing scenario and a tool marked `fault`. That’s the timeout you injected. Try changing the fallback reply to “Your order has shipped.” and rerun the test. **Offers a retry** will fail. Restore the original reply before running the full suite.

For a separate TypeScript check, install any missing development types and run the starter’s compiler configuration.

```sh
npm install -D typescript @types/node @cloudflare/workers-types@5
npx tsc -p evalkit-workers
```

## Use an existing Vitest suite

1. In your **Node.js Vitest config**, keep your existing `cloudflareTest` plugin, Worker entry point, and local bindings. Import `evalReporter` from `@leitware/evalkit/reporter` in the Vitest config and add it to the reporters under `test`, for example `reporters: ['default', evalReporter()]`. Use `evalReporter({ fixturePricing: true })` for simulated costs. Only tests registered with `test.eval` enter the HTML report.
2. In the **Worker test**, import `defineWorkerSuite` and checks from `@leitware/evalkit/cloudflare` and `test` from `@leitware/evalkit/vitest`. The package root loads Node.js filesystem code. Resolve bindings inside the test with `bindings: () => ({ DB: env.DB })`, using `env` from `cloudflare:workers`. Save only JSON-compatible observations in `state`. Keep credentials and binding objects out of the report.
3. Inside **`createAgent`**, replace the example’s inline `generateText` logic with your agent function. Pass it the conversation, `signal`, and the model and tools described below. This keeps your production prompts, retries, and stopping rules under test.

### Connect an AI SDK 7 agent

Import the helpers from `@leitware/evalkit/ai`. Use one instrumentation path for each call to avoid counting it twice.

| If your app needs to… | Use |
| --- | --- |
| Trace `generateText` or [`streamText`](#trace-a-streaming-response) | `traceModel(ctx, model, rates)` with a `LanguageModelV4`. Omit `rates` if you only need calls and tokens. |
| Replace one tool with a typed mock | `aiTool(ctx, 'lookupOrder')` in the app’s tool set. |
| Supply every tool declared in the suite | `aiTools(ctx)`. Define each tool’s behaviour in the scenario’s `mocks`. |
| Build a new tool loop | `aiAgent<typeof tools>({ model, instructions, tools: ['lookupOrder'] })`. The adapter records each step. |
| Test an app that already owns the conversation loop | [Return observed turns with `defineConversation`](#use-an-existing-conversation-runner). |

`agentBudget` checks recorded calls, tokens, and estimated USD after the scenario runs, including subagents. It cannot stop charges. Pass prices per million tokens as `{ input, cachedInput, output }`. A missing price or usage record makes the corresponding cost check inconclusive. Judges and simulated users contribute separately to overall usage.

### Trace a streaming response

Use `traceModel` at the point where your app calls `streamText`. Consume the stream inside the turn so the provider can report its final usage.

```ts
import { streamText } from 'ai'
import { traceModel } from '@leitware/evalkit/ai'
import type { Trace } from '@leitware/evalkit/cloudflare'

async function reply(ctx: Trace, model: Parameters<typeof traceModel>[1], prompt: string) {
  const result = streamText({
    model: traceModel(ctx, model),
    prompt,
    abortSignal: ctx.signal,
    maxRetries: 0,
  })
  let text = ''
  for await (const chunk of result.textStream) text += chunk
  return text
}
```

Open **Trace** and expand the model call. `firstTextMs` measures time from starting the call to reading the first nonempty text delta. It includes any delay before your app starts reading. Tool-only streams can omit this field. The span also records tool names, finish reason and final usage. A cancelled stream or a missing finish event leaves usage incomplete. An error event marks the span as an error even if the provider later reports usage.

The model wrapper leaves prompt bodies, raw chunks and reasoning out of the span. The conversation still includes the reply your agent returns. For streaming through an existing 0.2 Workers starter, update the success response in `vitest.config.ts` to pass `response.body` into `new Response` directly. The earlier starter buffered the entire response.

### Check side effects and failures

- For **retries**, [the reminder test](../examples/workers/agent.worker.ts) sends the same ID twice through `SELF.fetch`. The [Worker](../examples/workers/entry.ts) uses `INSERT OR IGNORE`. The test queries D1 to verify one stored row, even if the final reply sounds correct.
- To **simulate an outage**, return `fault.timeout()`, `fault.unavailable()`, or `fault.denied()` from a mock. A missing mock, thrown exception, or invalid output signals a problem with the test setup. A tool routed through Evalkit has no fallback to a live service.
- To **cache judge responses**, use `scenario.run({ cache: kvCache(env.EVAL_CACHE) })`. Use a dedicated local KV namespace. The [KV test](../examples/workers/cache.worker.ts) shows two identical judge requests reaching the mock once. Agent and tool calls still run each time.
- The [offline starter configuration](../examples/workers/vitest.config.ts) **blocks outbound Worker requests** with HTTP 403. Keep this rule for offline tests. Your own Vitest config, Node.js code, and live providers can access external services unless you restrict them.

## Use an existing conversation runner

Supply an adapter that returns the turns observed in your app. Here `runBookingFixture` is your runner. Each turn contains `user`, `decision`, and optional `events`. Keep the expected outcome separate from the observations.

```ts
import { check, decisionIs, defineConversation } from '@leitware/evalkit/cloudflare'
import { test } from '@leitware/evalkit/vitest'

test.eval(defineConversation<{ reads: string[] }>({
  suite: 'Support',
  id: 'support.lookup-outage',
  name: 'Escalates an unavailable booking',
  description: 'When the booking service fails, the assistant requests staff help privately.',
  goal: 'Verify a booking without disclosing unverified details.',
  async run(signal) {
    const result = await runBookingFixture(signal)
    return { turns: result.turns, state: { reads: result.reads } }
  },
  expect: [
    decisionIs('handoff'),
    check('Single lookup', ({ state }) => state.reads.length === 1),
  ],
}))
```

Set `recordedAt` only for a saved run. Include measured `usage` on observed model events and leave unknown values out. Use `inboxDecision` to convert a structured action into a reply, handoff, opt-out, ignore, or workflow decision. Private actions end the conversation with an empty reply. A workflow decision requires a workflow ID.

For a scheduled task, `user.scheduled('Afternoon break')` starts a turn with an empty conversation. For a normal customer reply, your agent can return a string.

[Inspect results and compare runs](cli.md) · [Back to Evalkit](../README.md)
