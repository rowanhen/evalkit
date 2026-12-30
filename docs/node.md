# Test an agent in Node.js

Use the CLI to run TypeScript scenarios in an ESM project with Node.js 22.12 or newer. For Cloudflare bindings, use the [Workers guide](workers.md).

```sh
npm install -D @leitware/evalkit zod@4
npx evalkit init
npx evalkit run
```

Open the HTML file printed by the CLI. The starter in `evals/starter.eval.ts` echoes a greeting and checks the reply. It runs entirely on your machine. Add `.evalkit/` to `.gitignore` to keep transcripts and cached responses out of Git.

## Handle a tool timeout

Create `evals/stock.eval.ts`. This test verifies that a stock lookup uses the right product code, runs only once, and offers a retry when the service times out.

```ts
import { defineSuite, fault, user } from '@leitware/evalkit'
import { z } from 'zod'

const shop = defineSuite({
  name: 'Shop',
  tools: {
    stock: {
      description: 'Look up stock',
      input: z.object({ sku: z.string() }),
      output: z.object({ count: z.number() }),
    },
  },
  state: () => ({ lookups: 0 }),
  createAgent: () => async (ctx, messages) => {
    const sku = messages.at(-1)!.content
    try {
      const { count } = await ctx.invoke('stock', { sku })
      return count + ' available'
    } catch {
      return 'Stock check failed. Please try again later.'
    }
  },
})

export default [
  shop.scenario({
    id: 'stock.timeout',
    name: 'Offers to retry a stock check',
    description: 'When the stock service times out, the assistant offers to retry without inventing availability.',
    tags: ['Recovery'],
    user: user.script('A12'),
    mocks: {
      stock: (_, state) => {
        state.lookups++
        return fault.timeout()
      },
    },
    expect: [
      shop.calledWith('stock', input => input.sku === 'A12'),
      shop.check('No duplicate lookup', ({ state }) => state.lookups === 1),
      shop.check('Offers retry', ({ messages }) =>
        messages.at(-1)!.content === 'Stock check failed. Please try again later.'),
    ],
  }),
]
```

```sh
npx evalkit run --id stock.timeout
npx evalkit inspect stock.timeout --section tools
```

The tool trace shows a timeout. The scenario passes because the agent recovered as expected. Replace the function returned by `createAgent` with your own agent and rerun the same checks.

## Write a scenario

Keep the `id` stable across versions so reports can match results. The CLI imports the default export of each `evals/**/*.eval.ts` file as an array of scenarios. Only load trusted files. Use a separate TypeScript check because the CLI transpiles files as it loads them.

| Field | Rule |
| --- | --- |
| `name` | Start with a capital letter. Use at least three words and at most 64 characters. Omit IDs and terminal punctuation. |
| `description` | Write one sentence in the form `When <condition>, <expected outcome>.` Use at least two words for the condition and three for the outcome, with at most 160 characters in total. |

For generated metadata, call `validateScenarioText(metadata)` before passing it to the scenario. Keep state and tool inputs and outputs JSON-compatible.

- Each run creates a fresh agent session. Keep state that should survive between turns inside `createAgent`. The agent receives the visible conversation. The simulated user's private goal stays hidden.
- Use `user.script` for fixed turns or `user.replay` to replay only the user’s turns from an existing conversation. To exercise combinations, generate cases with `matrix({ persona: ['busy', 'friendly'], retry: [true, false] })` and give each case a unique ID.
- Route tools through `ctx.invoke` or [the AI SDK helpers](workers.md#connect-an-ai-sdk-7-agent). Use `mock.sequence<number>(fault.timeout(), 1)` as the stub for a tool that returns a number to simulate a successful retry. The sequence repeats its last value. Use `ctx.child` to group nested agent calls.
- Use `user.simulate` with a private goal, persona, and turn limit for generated dialogue. Reaching the limit ends the conversation. Check goal completion separately. For subjective checks, use `rubric.judge` or `tone.matches`. Judges must cite observed message or tool IDs. Compare their grades with human judgements before relying on them.

## Run with Vitest or directly

Install Vitest and put this in `evals/stock.test.ts` beside the scenario file.

```ts
import { test } from '@leitware/evalkit/vitest'
import scenarios from './stock.eval.js'

for (const scenario of scenarios) test.eval(scenario)
```

Run `npx vitest run evals/stock.test.ts`. Vitest reports failures normally. Add [the reporter](workers.md#use-an-existing-vitest-suite) to save HTML and run history. From TypeScript, use `await scenario.run()` to obtain messages, checks, spans, state, timing, and usage directly.

## Try a live model

For a provider-independent suite, use [the live starter](live.md#nodejs). Run `npx evalkit init --live` once, then `npx evalkit run --live` with your model configured. Keep your own prompts, checks, and tools in `evalkit-live/*.eval.ts`.

### Optional support ticket example

The [support example](../examples/live.eval.ts) sends prompts, simulated conversations, and grading evidence to OpenAI. It can incur charges. Run it only if you intend to make paid calls.

In a built source checkout, set `OPENAI_API_KEY`, `EVAL_AGENT_MODEL` (tool calling), and `EVAL_JUDGE_MODEL` (structured output) in the environment.

```sh
node dist/cli.js run examples/live.eval.ts --no-cache --concurrency 1
```

The example omits prices. Provide `rates` to `aiAgent` and as the third argument to `aiModel` for cost estimates. Unpriced usage appears as `null`. Budget checks run after execution.

[CLI and reports](cli.md) · [Back to Evalkit](../README.md)
