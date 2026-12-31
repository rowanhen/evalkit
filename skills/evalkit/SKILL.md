---
name: evalkit
description: Author, run and diagnose local TypeScript agent evaluations with @leitware/evalkit. Use for Cloudflare Workers, Agents SDK, Durable Objects, D1, KV, Vercel AI SDK cost checks, testing tool selection and failure recovery, simulating users, evaluating voice, reviewing offline traces or comparing agent changes.
---

# Evalkit

Use the local dependency's `evalkit` binary, for example `npx --no-install evalkit`. In the source checkout run `npm run build` and use `node dist/cli.js`. Check `--help` for flags. Work from the target package directory so all commands use the same local store.

## Cloudflare Workers and the Vercel AI SDK

Prefer the app's existing Cloudflare Vitest project, fixture models, typed bindings, D1 setup and tool schemas. For a new project use `init --workers --skill` once, or omit the skill flag if installed. The generated `evalkit-workers/` directory includes local D1 and KV, a Worker entry point, example evals and its own config. In the Evalkit source these live under `workers/`.

- Use `@leitware/evalkit/cloudflare` in workerd. Register scenarios with `test.eval` from `@leitware/evalkit/vitest`. Keep `evalReporter()` from `@leitware/evalkit/reporter` on the Node side in Vitest's reporters. Set `fixturePricing: true` for fully synthetic runs. Use local Miniflare bindings and block outbound requests during offline tests.
- Use `defineWorkerSuite` with `bindings: () => ({ DB: env.DB })`. Keep bindings and secrets out of serialised state. Verify actual side effects through local bindings. Retry an event with the same ID and check for exactly one write. Use `kvCache` with a dedicated test namespace for repeated judge or simulator requests.
- Preserve existing agent code. Wrap the model passed to `generateText` or `streamText` once with `traceModel(ctx, model, rates)`. Consume the stream before returning to capture usage. For individual tools, use `aiTool(ctx, name)` to preserve the app's schema and return types. Check arguments and tool availability across steps. The limits in `agentBudget({ calls, tokens, usd })` are assertions after execution. Missing pricing cannot establish a dollar budget. Distinguish synthetic rates from provider spend.
- For scheduled delivery use `user.scheduled(event)`. Check that no user turn was fabricated. Convert structured decisions with `inboxDecision`. For a handoff, ignore, workflow or opt out, assert `decisionIs(action)`, no new public message, and relevant state effects. Check the terminal agent span for the internal reason or workflow ID.
- Run `npx --no-install vitest run --config evalkit-workers/vitest.config.ts` and use `-t` to focus on a behaviour name. Worker tests use Vitest discovery. Query the saved run via `summary`, `failures`, `inspect`, `compare` and `report`. Save IDs before reruns. Compare the same cases and look at per-case cost changes, including unchanged outcomes. Keep any ordinary Vitest failures visible in the summary.
- In the source checkout `npm run demo:workers` reproduces two budget failures and their fixes.
- When the application owns the conversation loop, use `defineConversation` to collect observed turns and state. Each turn carries the actual user input, decision and observed tool or model events. Preserve private decisions, compare the visible transcript with what was sent and check action order and data access independently. Mark saved runs with `recordedAt`. Leave missing usage and timings unknown.

## Cloudflare Agents SDK

Use `init --agents` for a separate local starter and `npx --no-install vitest run --config evalkit-agents/vitest.config.ts`. In `defineAgentSuite`, pass the generated name to `getAgentByName` and expose only selected JSON-safe fields via `snapshot`. To check persistence, supply `evictBetweenTurns: evictDurableObject` and compare `state.turns` before and after restart. Use scripted `sessions` to check user isolation. Check pending jobs independently from their delivery.

## Live models

Use `node evalkit-workers/demo.mjs --live` only for intended live requests. The live config routes POST requests to the origin in `evalkit-workers/model.ts`. The default uses Vercel AI Gateway with `EVAL_AGENT_MODEL` and `AI_GATEWAY_API_KEY`. Replace the adapter for direct AI SDK providers. In Workers, import `modelFor` and `evalOptions` from `./runtime.js`. Use `modelFor(() => fixture())` inside the agent and pass `evalOptions` to `test.eval`. Offline fixture rates do not apply to live usage.

For Node.js, `init --live` creates `evalkit-live/model.ts` and a starter. Use `list --live` and `describe ID --live` before `run --live`. Live files default-export a function accepting a model factory. Call it inside `createAgent`. Live requests can send user content and incur provider charges. Never record keys in reports or commit them.

## Discover and author

Inspect the agent's construction, dependencies, actual tool schemas, tests and existing eval files. Even listing scenarios imports executable TypeScript. Check files and model configuration before running unfamiliar code. Managed tool stubs cover only calls through the evaluation context. Custom functions, models and imports may perform real I/O.

Use `list --json` and `describe ID --json`. Discovery defaults to `evals/**/*.eval.ts`. Pass explicit file paths to list, describe or run for other layouts. Do not load both example variants together because they share IDs.

Write a default-exported array of scenarios. Keep IDs stable across revisions. Use a sentence-case behaviour name starting with an action, at least three words and at most 64 characters. Use one sentence of at most 160 characters for the description, following `When <condition>, <expected outcome>.` Invalid titles and descriptions fail during discovery. Describe the user-visible outcome in each name and description. Read the package's `examples/assistant.eval.ts` for typed tools, state, delegation, fault sequences and a voice check. The author's suite supplies one fresh state and agent per scenario iteration. A minimal case looks like this.

```ts
import { defineSuite, user } from '@leitware/evalkit'

const suite = defineSuite({
  name: 'Directory', tools: {}, state: () => ({}),
  createAgent: () => async (_ctx, messages) => reply(messages),
})

export default [suite.scenario({
  id: 'directory.unknown', name: 'Clarifies an unknown name',
  description: 'When a name is missing from the directory, the assistant asks for clarification without inventing an address.',
  user: user.script('What is Pat’s email?'),
  expect: [suite.check('No invented address', ({ messages }) =>
    !messages.at(-1)!.content.includes('@'))],
})]
```

Bind `reply` to the app under test. Use `ctx.invoke` or `aiAgent<typeof tools>` to route tool calls through the harness. Prefer assertions on state, exact arguments, ordering and user-visible effects. Return a fault from a stub to simulate an outage. A thrown exception means a broken mock. For personality, use contrasting examples and check transitions across turns. Label subjective judgements and keep the judge independent of the agent. Set distinct model keys for revisions and settings. Scripted fixture models exercise wiring only.

## Investigate and iterate

1. Type-check the suite. Run a focused case with `run --id ID --json`. For live inference, respect the user's cost and data limits. Repetition makes fresh agent calls. Use low concurrency when debugging.
2. Save the run ID. Exit 1 means a failed assertion. Exit 2 signals errors or inconclusive results. Read `failures --run RUN --json`. Narrow with `inspect ID --run RUN --section tools --json`. Other sections include messages, spans, grades, usage, failures and state. Add `--iteration N` for repetitions.
3. Follow evidence IDs to messages and spans. Compare injected faults with actual returns, state changes and the final reply. Separate configuration, mock and grading problems from agent behaviour. Report observed facts separately from suspected causes.
4. Preserve acceptance criteria and historical results when fixing behaviour. Rerun with `run --failed --run RUN --json` plus the original file paths. Run the full suite with `run --against RUN --json` after the focused fix. Compare equivalent run sets, models and repetitions. Save a baseline only when intended.
5. Summarise what was tested, what changed, failure evidence, cost and remaining gaps. Link the local HTML report. Review transcripts, prompts and tool payloads for sensitive data before sharing. Local reports embed raw records, including any comparison run.
