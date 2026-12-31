# Test a Cloudflare Agent across restarts

A reply can sound right even if an agent loses its state. This starter saves a preference, evicts the running Durable Object, then asks for the preference from a new instance. The second request contains only the question. The agent has to read what it saved.

## Run the starter

Use Node.js 24 in a project with `"type": "module"` in `package.json`.

```sh
npm install -D @leitware/evalkit "agents@^0.39.0" vitest@5 @cloudflare/vitest-plugin@1
npx evalkit init --agents
npx vitest run --config evalkit-agents/vitest.config.ts
```

This creates `evalkit-agents/` alongside any existing Workers starter. It uses the Cloudflare Agents SDK, Vitest and a SQLite-backed Durable Object in the local Workers runtime. The Worker blocks outbound requests. No account, API key or deployed service is required.

Open the printed `report.html`. **Zero model calls** is expected. The [sample agent](../examples/workers/agents/entry.ts) handles a few exact commands in code. Its state changes, evictions and scheduling operations run through Cloudflare’s SDK.

| Scenario | What to inspect |
| --- | --- |
| Remembers units after eviction | Open **Trace** for the eviction. Under **State**, the instance ID changes and the saved units stay metric. |
| Keeps user preferences separate | In **Conversation**, Bob starts with no preference. Alice still sees metric after Bob selects imperial. |
| Schedules a reminder once | **State** shows one pending reminder after the retry. This checks scheduling and deduplication. The test does not wait for delivery. |

Try removing `{ idempotent: true }` from the schedule call in `evalkit-agents/entry.ts`. Run the commands below. The second request now leaves two pending reminders. Restore the option and rerun to see the check pass.

```sh
npx vitest run --config evalkit-agents/vitest.config.ts -t "Schedules a reminder once"
npx evalkit inspect reminder.retry --section state
```

## Use your own agent

Start with the [three scenarios](../examples/workers/agents/memory.worker.ts). Change the Worker entry point and Durable Object binding in `evalkit-agents/vitest.config.ts` to your local test Worker, or use your existing Cloudflare Vitest configuration with [Evalkit’s reporter](workers.md#use-an-existing-vitest-suite).

```ts
import { env } from 'cloudflare:workers'
import { evictDurableObject } from 'cloudflare:test'
import { getAgentByName } from 'agents'
import { defineAgentSuite, user } from '@leitware/evalkit/cloudflare'
import { test } from '@leitware/evalkit/vitest'

const memory = defineAgentSuite({
  name: 'Weather assistant',
  tools: {},
  getAgent: name => getAgentByName(env.MEMORY, name),
  snapshot: agent => agent.snapshot(),
  evictBetweenTurns: evictDurableObject,
  send: ({ agent, message }) => agent.respond(message),
})

test.eval(memory.scenario({
  id: 'units.imperial',
  name: 'Recalls a saved preference',
  description: 'When the agent restarts, the saved preference is still available.',
  user: user.script('Use imperial units.', 'Which units do I use?'),
  expect: [
    memory.check('Reloads the saved units', ({ state }) =>
      state.turns[1]?.before.units === 'imperial'),
    memory.check('Answers in imperial units', ({ messages }) =>
      messages.at(-1)?.content === 'imperial'),
  ],
}))
```

- **`getAgent`** receives a unique name for each session in each run. Pass that name to the local namespace so repeated runs start cleanly.
- **`snapshot`** reads the fields you want to check. Each entry in `state.turns` contains `session`, `evicted`, `before` and `after`. Return only JSON-safe test data. Use a test-only wrapper or `runInDurableObject` to inspect internal state without exposing a debug method in production.
- **`evictBetweenTurns`** runs before each returning session. Evalkit then resolves the same name again. Omit it to keep the instance warm.
- **`send`** receives the selected stub, current message, session label and Evalkit context. Call your agent’s method and return its text or a typed decision. Pass `ctx.signal` to cancellable work. Model calls inside a separate Durable Object need instrumentation there. Wrapping the RPC alone cannot report their token usage.
- **`sessions`** on a scripted scenario assigns one label per turn, for example `['Alice', 'Bob', 'Alice']`. Repeated labels address the same Durable Object. Omit the array for a single conversation. The report contains the whole scenario, including both users’ messages.

Add `.evalkit/` to `.gitignore`. Keep credentials, real user data and binding objects out of snapshots. For model behaviour, see [AI SDK streaming](workers.md#trace-a-streaming-response) and [live Workers evals](live.md#cloudflare-workers).
