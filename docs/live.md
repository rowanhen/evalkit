# Run evals with your own model

Choose [Cloudflare Workers](#cloudflare-workers) for Worker bindings or [Node.js](#nodejs) for a standalone suite. Both starters have one editable `model.ts` file. You can switch models without editing the scenarios.

**Live runs send prompts and tool data to your provider and may cost money.** Use synthetic inputs, keep secrets in your environment, and add `.evalkit/` to `.gitignore`. The supplied scenarios redact the configured API key in captured strings. Review reports for other sensitive data before sharing.

## Cloudflare Workers

Follow the [Workers quick start](../README.md#try-the-workers-demo) once. The default adapter uses the [Vercel AI Gateway](https://ai-sdk.dev/providers/ai-sdk-providers/ai-gateway) included in AI SDK 7. Set `AI_GATEWAY_API_KEY` in your environment and choose a model that supports tool calling and structured output. For example, try [GPT 5.4 Mini](https://vercel.com/ai-gateway/models/openai/gpt-5.4-mini).

```sh
export EVAL_AGENT_MODEL="openai/gpt-5.4-mini"
node evalkit-workers/demo.mjs --live
```

For a single case, add `-t "opt out"`. From a clone of Evalkit itself, use `npm run demo:workers -- --live`. The Worker runs locally with Miniflare. You don’t need a Cloudflare account.

The live command runs the three scenarios once. The included agents each make one non-streaming generation with SDK retries disabled and a 1,024 output token limit. The limits apply to the supplied examples. A custom agent or provider may make more requests.

| Scenario | What the model does | What runs locally |
| --- | --- | --- |
| `scheduled.retry` | Chooses whether to call `enqueue` and supplies the reminder and request ID | The test retries the actual tool input and checks for one D1 row and a confirmation. |
| `club.offline` | Requests the customer’s booking by venue | A simulated outage exercises the Worker’s private handoff. A missing lookup or public reply fails. |
| `workflow.unsubscribe` | Classifies the request and extracts any fields | The test checks the opt-out decision and verifies that no fields were collected. |

Evalkit grades the observed behaviour, so the result can vary between runs. A failed check exits nonzero and leaves a report to inspect. Look at **Trace** for the model and tool calls. **Usage** shows provider token counts where available. The starter checks model call counts and leaves USD unpriced. The offline comparison’s synthetic prices and expected pass totals apply only to its fixtures.

### Add your own Worker scenarios

Create a `*.worker.ts` file in `evalkit-workers/`. Use the [full Worker example](workers.md#add-a-scenario-to-the-starter) or copy a case in `agent.worker.ts`. Keep the same user inputs, local tools, and expectations for both modes. In your Worker test, import `modelFor` and `evalOptions` from `./runtime.js`. Call `modelFor(() => yourFixture())` inside `createAgent` and pass the result to your existing AI SDK code. Pass `evalOptions` to `test.eval(scenario, evalOptions)` for key redaction. A missing live setting stops the run.

Use the appropriate Vitest config for your edited suite. The first command is offline. The second calls the provider.

```sh
npx vitest run --config evalkit-workers/vitest.config.ts
npx vitest run --config evalkit-workers/vitest.live.config.ts
```

The offline config blocks outbound Worker requests, even if keys are set. The live config permits POST requests only to the origin in `model.ts` and refuses redirects. Providers must work in the Workers runtime. To contact a local provider, use an HTTP loopback origin such as `http://127.0.0.1:1234`. For other hosts use HTTPS.

### Upgrade a 0.1 starter

Installing a new package version leaves generated files untouched. The old demo ignores `--live`. Update your dependency, move your existing `evalkit-workers/` directory to a backup location, and run `npx evalkit init --workers` again. Bring your custom scenarios into the new directory. A live run prints the model ID and provider origin at startup.

## Node.js

In an ESM project, generate a separate live suite. Listing or describing the supplied cases needs no credentials.

```sh
npm install -D @leitware/evalkit "ai@^7.0.187"
npx evalkit init --live
npx evalkit list --live
```

Set `AI_GATEWAY_API_KEY` and `EVAL_AGENT_MODEL` as above, or [change providers](#change-providers). Run both language detection cases with `npx evalkit run --live`, or just the French one with `npx evalkit run --live --id language.fr`.

Edit `evalkit-live/starter.eval.ts` or add another `*.eval.ts` file in that directory. Each live file exports a function that receives a model factory and returns an array of scenarios. Here’s a complete additional case that tests a different task.

```ts
import { defineSuite, user } from '@leitware/evalkit'
import { aiAgent, type LiveModelFactory } from '@leitware/evalkit/ai'

export default function scenarios(createModel: LiveModelFactory) {
  const suite = defineSuite({
    name: 'Extraction',
    tools: {},
    state: () => ({}),
    createAgent: () => aiAgent({
      model: createModel(),
      instructions: 'Return only the order ID from the message.',
      maxSteps: 1,
    }),
  })

  return [suite.scenario({
    id: 'extract.order',
    name: 'Extracts the order ID',
    description: 'When the customer mentions an order, the agent returns just its ID.',
    user: user.script('I bought two items under order B-123.'),
    expect: [suite.check('Exact ID', ({ messages }) =>
      messages.at(-1)?.content.trim() === 'B-123')],
  })]
}
```

Create models inside `createAgent` so discovery stays offline. The CLI runs one live scenario at a time by default and disables the Evalkit response cache. Plain `evalkit run` continues to discover arrays in `evals/`. It never discovers `evalkit-live/` by default. Only import trusted files.

## Change providers

For another Gateway model, change `EVAL_AGENT_MODEL` to its provider/model ID. For a direct AI SDK provider, replace `evalkit-workers/model.ts` or `evalkit-live/model.ts` with an adapter returning a `LanguageModelV4`. You can import your existing model factory here.

For example, install `npm install -D @ai-sdk/openai@4` to use the [direct OpenAI provider](https://ai-sdk.dev/providers/ai-sdk-providers/openai). Set `OPENAI_API_KEY` and use the provider’s own model ID, such as `gpt-5.4-mini`.

```ts
import { createOpenAI } from '@ai-sdk/openai'
import type { LiveProvider } from '@leitware/evalkit/ai'

export const provider: LiveProvider = {
  origin: 'https://api.openai.com',
  apiKeyEnv: 'OPENAI_API_KEY',
  createModel: (modelId, apiKey) => createOpenAI({ apiKey }).chat(modelId),
}
```

For a keyless local model set `apiKeyEnv: null` and configure your SDK adapter’s base URL. `origin` is the allowed scheme, host, and optional port, without a path. It restricts outbound requests in Workers. Node.js runs your provider directly.

## Compare models

Save the first result with `npx evalkit baseline save`. Change the model ID, rerun the same command, and use `npx evalkit compare`. To open both traces in one file, use `npx evalkit report --against ID --out comparison.html` with the first run ID from `npx evalkit history`. Keep scenario IDs, inputs, prompts, and checks stable.

[Workers guide](workers.md) · [Node.js guide](node.md) · [CLI and reports](cli.md)
