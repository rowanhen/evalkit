# Evalkit

Write typed scenarios for an agent, reproduce failures and open a self-contained HTML report. The CLI and coding-agent skill use the same evidence as the report. Requires Node 22.12 or newer. No server or account is required for the offline demo.

## Quick start

Install Evalkit as a development dependency in an ESM project.

```sh
npm install -D @leitware/evalkit
npx evalkit init --skill
npx evalkit run
```

Open the printed HTML path to inspect the conversation, checks, tool traces and usage. Keep the local `.evalkit/` directory out of source control. For a Workers project use the Workers starter below.

## Start with Cloudflare Workers

Run the portable examples in this checkout with `npm ci` and `npm run demo:workers`. The command compares two prewritten implementations against the same acceptance criteria. Open the printed report and choose **Comparison**. Each status opens that version's evidence.

| Behaviour | Earlier version | Revised version |
| --- | --- | --- |
| Queue a reminder once | A model confirms the result after two deliveries | Two D1 receipts prove the retry was deduplicated |
| Hand off a private booking | A second model call processes a failed lookup | The agent hands off on the tool error without a customer reply |
| Honour an opt out | Structured extraction uses one call | The same check stays green |

The Workers demo goes from one passing case to three, using six model calls before and four after. Fixture rates and token counts yield $0.00180 and $0.00120. These numbers illustrate the budget checks. The demo uses scripted AI SDK responses, local D1 and KV, and blocks outbound requests. It requires no Cloudflare account. The cache test checks that two judge requests with the same key reach the model once.

### Add the starter to another project

Use the project's package manager and existing compatible dependencies. From a fresh ESM package with Node 22.12 or later, run these commands.

```sh
npm install -D @leitware/evalkit 'ai@^7.0.187' zod@4 vitest@5 @cloudflare/vitest-plugin@1 @cloudflare/workers-types@5 @types/node typescript
npx evalkit init --workers --skill
npx tsc -p evalkit-workers
npx vitest run --config evalkit-workers/vitest.config.ts
npx evalkit summary --json
node evalkit-workers/demo.mjs
```

The new `evalkit-workers/` directory is isolated from your app's existing Wrangler and Vitest config. Omit `--skill` if the project already has the skill. The demo script checks the original three IDs and budgets. Use Vitest directly when adding scenarios.

### Integrate into an existing Workers test suite

1. In the Node-side Vitest config keep your existing `cloudflareTest` plugin, Worker entry point, environment types and local Miniflare bindings. Import `evalReporter` from `@leitware/evalkit/reporter` and add `reporters: ['default', evalReporter()]` under `test`. Set `fixturePricing: true` in the reporter options for an entirely scripted run. Only `test.eval` results enter the report. Ordinary tests keep their existing Vitest output.
2. In Worker tests use `@leitware/evalkit/cloudflare` for the runtime and `@leitware/evalkit/vitest` for registration. The package root includes Node filesystem code. Define bindings as a function so they resolve during a test. Pass only the bindings the agent needs. Put JSON-compatible observations in state and keep credentials and bindings out of state.
3. Pass your app's existing AI SDK 7 model implementing `LanguageModelV4` through `traceModel(ctx, model, rates)` at the injection point. This wraps non-streaming `generateText` calls, preserving the app's own prompts, retries, tool selection and stopping rules. It records tool names, counts and usage. Supply `aiTool(ctx, 'listReminders')` to bridge an individual mock into the app's own tool set, or `aiTools(ctx)` for the full set. The single-tool form preserves its input and return types across different installed SDK versions. Use a single instrumentation path per call to avoid double counting.
4. Keep the Worker, tests and mocks local. The starter uses `SELF.fetch` to exercise the Worker handler and verifies actual D1 state. Use `kvCache(env.EVAL_CACHE)` with a dedicated local KV namespace and pass it to `scenario.run({ cache })`. Agent and tool executions remain fresh. The cache only covers structured simulator and judge requests.

This pattern fits an existing Worker test file. Supply the app's model fixture, tool schemas and adapter in the surrounding module.

```ts
import { env } from 'cloudflare:workers'
import { defineWorkerSuite, user, agentBudget, decisionIs } from '@leitware/evalkit/cloudflare'
import { traceModel, aiTool } from '@leitware/evalkit/ai'
import { test } from '@leitware/evalkit/vitest'

const suite = defineWorkerSuite({
  name: 'Reminders',
  bindings: () => ({ DB: env.DB }),
  state: () => ({ reads: 0 }),
  tools: { listReminders: reminderSchema },
  createAgent: ({ env, signal }) => async (ctx, messages) => {
    const model = traceModel(ctx, fixtureModel(), fixtureRates)
    const tools = { listReminders: aiTool(ctx, 'listReminders') }
    return reply({ db: env.DB, signal, model, tools, messages })
  },
})

test.eval(suite.scenario({
  id: 'reminders.empty',
  name: 'Explains an empty schedule',
  description: 'When the list is empty, the assistant explains that nothing is scheduled.',
  user: user.script('What reminders do I have?'),
  mocks: { listReminders: (_, state) => {
    state.reads++
    return { reminders: [], nextCursor: null }
  } },
  expect: [
    suite.called('listReminders', 1),
    decisionIs('reply'),
    suite.check('Explains the empty list', ({ messages }) =>
      /no (upcoming )?reminders/i.test(messages.at(-1)?.content ?? '')),
    agentBudget({ calls: 3, tokens: 360, usd: 0.001 }),
  ],
}))
```

Use `user.scheduled('Afternoon break')` to start one turn with empty inbound history. Return a string for a normal reply. For structured inbox agents use `inboxDecision(result)`. A private handoff, opt out, ignore or workflow selection ends the simulation and leaves the transcript free of invented customer-facing text. A workflow selection requires its ID. Look in the top-level agent span for the reason and workflow ID.

`agentBudget` checks measured model calls after the scenario, including subagents. Judges and simulators appear separately in overall usage. Prices use USD per million tokens. Missing usage or prices make the relevant check inconclusive. This is a regression check and cannot prevent provider charges. Comparisons sum cost changes for matching IDs and iterations only. A missing price makes that delta unknown.

### Bring an existing conversation runner

Use `defineConversation` when your application already owns the conversation loop. It works from the package root and `@leitware/evalkit/cloudflare`. Return actual turns, tool or model events and whatever state your checks need. Keep expectations separate from observed data. Set `recordedAt` only for a saved run.

```ts
import { check, decisionIs, defineConversation } from '@leitware/evalkit/cloudflare'
import { test } from '@leitware/evalkit/vitest'

const outage = defineConversation<{ reads: string[] }>({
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
})
test.eval(outage)
```

Here `runBookingFixture` is the application adapter. A turn has `user`, `decision` and optional `events`. A private decision has an empty reply and any internal reason remains in the agent span. Add `usage` to observed model events when measured. Avoid manufacturing timing, arguments, prices or provider responses from expected values.

For fast iteration run Vitest with `--config workers/vitest.config.ts -t 'Hands off'` or use its watch mode. Save the run ID before changing the agent. After rerunning the same set, use `node dist/cli.js compare --against RUN --json` or `node dist/cli.js report --against RUN`. In an installed project substitute `npx evalkit` and `evalkit-workers/vitest.config.ts`.

## Try the personal assistant demo

From the source checkout run `npm ci` once if dependencies aren't installed.

```sh
npm run demo
```

Open the printed HTML path. Choose **2 improved** and open the earlier **Failed** result for `calendar.outage`. Expand the calendar specialist's tool calls. Two unavailable responses led to a false booking confirmation. Open the new result to see the corrected reply. The other change, `voice.shift`, checks that the assistant stops joking when the user reports data loss.

The demo runs **two prewritten versions** of a personal assistant against the same 15 scenarios. It doesn't edit code. Vercel AI SDK 7 executes the tool loops, including a delegated calendar agent, with deterministic `MockLanguageModelV4` fixtures. The simulated user and voice judge also exercise structured SDK generation with scripted responses. Token counts are fixture estimates and the configured rates are zero. Passing this demo verifies the wiring, not a live model's skill or taste.

| Command | Purpose |
| --- | --- |
| `npm test` | Compile strict TypeScript, check negative type tests and run Vitest |
| `npm run test:report` | Run the demo and exercise the report in installed Chrome, offline |
| `node dist/cli.js --help` | Show all commands and flags in this checkout |
| `node dist/cli.js run` | Run the default offline examples in evals/ |
| `npm pack` | Build an installable tarball |

## Install in an existing project

```sh
npm install -D @leitware/evalkit
npx evalkit init --skill
npx evalkit run
```

This creates a small `evals/starter.eval.ts` and the project skill at `.agents/skills/evalkit/SKILL.md`. Use `npx evalkit skill` to install only the skill. Existing files are never replaced by these setup commands. Add `.evalkit/` to your project's ignore file. Install `zod@4` for authoring schemas, `ai@^7.0.187` for the optional SDK adapter and Vitest for the optional test wrapper. Use a modern ESM-aware TypeScript configuration such as NodeNext. The CLI transpiles files as it loads them. Run your project's type check separately.

## Author a scenario

Keep the machine ID stable across runs. The title and description are the human contract and are checked before a scenario can run.

- **Name** — Start with a capital letter and describe behaviour in at least three words, up to 64 characters. Use “Explains a calendar outage”. Leave IDs, version numbers and terminal punctuation out.
- **Description** — Use one English sentence of up to 160 characters. Write `When <condition>, <expected outcome>.` Use at least two words for the condition and three for the outcome. Example — “When the calendar is offline, the assistant suggests trying again later.”
- The TypeScript templates catch missing words and malformed descriptions in literals. For generated values, call `validateScenarioText(metadata)` to validate and narrow the object before spreading it into a scenario. The runtime validator checks formatting and common machine labels. Review the actual meaning against the assertions.

The offline viewer bundles React 19 and LEITWARE Composables at build time. The library’s DataTable handles search, filters, sorting, pagination and column visibility. Its Message and Trace components show the conversation and nested agent steps. Keep new controls in Composables and reserve native HTML for layout and document landmarks. Pass complete content to Tabs so Composables owns both entering and exiting panels. Use the built-in Badge dot for status changes and preserve reduced-motion support. Open Comparison to filter by outcome, then select a Before or After status to inspect its evidence. A failed case shows its first failure in the table. The detail pane lists every failure.

Place this in `evals/stock.eval.ts`.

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
    mocks: { stock: (_, state) => { state.lookups++; return fault.timeout() } },
    expect: [
      shop.calledWith('stock', input => input.sku === 'A12'),
      shop.check('No duplicate lookup', ({ state }) => state.lookups === 1),
      shop.check('Offers retry', ({ messages }) =>
        messages.at(-1)!.content.includes('try again')),
    ],
  }),
]
```

Run `npx evalkit run --id stock.timeout`. For Vitest, import the exported array from a separate test file.

```ts
import { test } from '@leitware/evalkit/vitest'
import scenarios from './stock.eval.js'
for (const scenario of scenarios) test.eval(scenario)
```

For standalone TypeScript or Bun use `await scenario.run()`. The result contains the conversation, checks, evidence IDs, nested spans, before/after state, timing and usage. Vitest reports failures in its normal test stream. Add the Vitest reporter for run history and HTML.

## Connect an agent

- Supply `createAgent` with a function returning a per-scenario session. Its returned function receives the evaluation context and visible conversation on each turn. The private goal is withheld. Keep persistent session state inside the factory.
- For a new SDK loop use `aiAgent<typeof tools>({ model, instructions, tools: ['stock'] })` from `@leitware/evalkit/ai`. The adapter creates a fresh ToolLoopAgent for each turn, passing prior text messages, limiting steps and logging step usage. Step durations include any tools run in the step. Do not add nested durations together.
- For existing code inject `aiTools(ctx)` into your SDK agent factory or call `ctx.invoke` directly. Use `ctx.child(name, input, child => ...)` for nested agents. For providers without SDK middleware emit model spans and usage through `ctx.start` and `ctx.end`. Hidden dependencies and remote calls are outside the framework's control.
- Use JSON-compatible plain state and schemas. Return a fault to inject a tool failure. `mock.sequence<'free'>(fault.timeout(), 'free')` repeats the last item when exhausted. A missing stub, thrown stub error or invalid return is a harness error. The managed tool environment has no live fallback.
- For subjective criteria use `rubric.judge(model, name, criteria)` or `tone.matches(model, voice)`. Include contrasting examples in `voice.examples`. Judges must cite existing message or tool IDs. Compare their reasoning with human-labelled examples before relying on them. `user.simulate` uses a private goal, persona and turn cap. Assert actual goal completion separately. Reaching the turn cap ends the conversation and runs the checks.
- `user.replay` takes recorded user turns in order and regenerates assistant turns. `matrix({ persona: ['busy', 'friendly'], retry: [true, false] })` generates four typed combinations. Map them to scenarios with unique IDs.

### Optional live smoke test

In the source checkout, configure `OPENAI_API_KEY`, `EVAL_AGENT_MODEL` and `EVAL_JUDGE_MODEL` in the environment. Choose models supporting tool calls and structured output respectively. The following command sends prompts, simulated conversations and grading evidence to the configured provider and can incur charges.

```sh
node dist/cli.js run examples/live.eval.ts --no-cache --concurrency 1
```

The live example omits prices. Set `rates` on `aiAgent` and pass rates as the third argument to `aiModel` to estimate USD per million input, cachedInput and output tokens. Unpriced SDK usage appears as null. Cache writes are charged at the input rate. Estimates cover recorded calls only. No spending limit is enforced.

## Coding-agent loop

```sh
npx evalkit list --json
npx evalkit describe stock.timeout --json
npx evalkit run --json
npx evalkit failures --json
npx evalkit inspect stock.timeout --section tools --json
npx evalkit inspect stock.timeout --section messages --json
npx evalkit coverage --json
```

Keep the run ID from the first run. After correcting the implementation use `run --failed --run ID`, then `run --against ID` for the full suite. For a persistent reference use `baseline save --run ID` and `compare`. Comparisons match scenario ID and iteration. Improvements and regressions count changes across the pass boundary. Unchanged means the status stayed the same. Changed covers transitions between non-passing statuses. Added and removed IDs are listed separately. Keep prompts, checks, fixture revisions and model settings under version control when comparing.

Exit codes are 0 for success, 1 for failed assertions and 2 for errors or inconclusive results. Queries return 0 on successful retrieval. Increase reliability testing with `--repeat 5 --concurrency 2`. Timeout defaults to 60 seconds per scenario. Cancellation is cooperative. Forward `ctx.signal` to custom integrations. Keep imported files free of console output when consuming JSON.

## Storage, speed and privacy

The CLI writes a manifest, line-delimited results and HTML under `.evalkit/runs/<id>/`. A run ID can be passed to `summary`, `failures`, `inspect`, `coverage` and `report`. Results are appended as scenarios complete. An interrupted run may have only partial data. `--dir` changes the root. `--out` selects a report path. The HTML embeds both runs when compared, including captured prompts, outputs and state. Export JSON in the viewer downloads the current run.

The CLI reuses successful structured simulator and judge responses by model key, role, prompt and schema. Change the key when changing provider, model or settings. Fresh agent and tool execution is intentional. Use `--no-cache` for independent samples. Programmatic runs opt in with `scenario.run({ cacheDir: '.evalkit/cache' })`. Local hits add zero billed tokens. Provider cache reads remain part of input token totals.

Use trusted scenario files only. Discovery imports executable code. The local store is unencrypted. Prefer synthetic data. For programmatic use, `scenario.run({ redact: (key, value) => ... })` accepts a JSON replacer applied to the returned result. It does not scrub the separate cache, outbound requests or arbitrary text inside strings. Disable caching for sensitive inputs. Review artifacts before sharing.

## Releases

Pull requests run the type checks, the local Vitest suites and a clean installation test. The release workflow runs these checks again for changes to the package on `main`. With npm trusted publishing configured for `rowanhen/evalkit` and `release.yml`, GitHub Actions publishes the package with provenance and pushes a matching version tag.

Use Conventional Commits. A `fix` or `perf` commit releases a patch, a `feat` releases a minor version and a breaking change releases a major version. Other changes alone do not publish. Run `npm run release:plan` with a full Git history to inspect the next version without publishing.
