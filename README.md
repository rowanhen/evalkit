# Evalkit

Test AI agents on **Cloudflare Workers** with the **Vercel AI SDK** and Vitest. Run the same scenarios offline or with your own model. Compare tool calls, D1 writes, and token usage in a single HTML report.

## Try the Workers demo

Use a project with `"type": "module"` in `package.json`. We recommend Node.js 24. For the offline demo, you can disconnect after installation. No Cloudflare account, API key, or server setup required.

```sh
npm install -D @leitware/evalkit "ai@^7.0.187" zod@4 vitest@5 @cloudflare/vitest-plugin@1
npx evalkit init --workers
node evalkit-workers/demo.mjs
```

Open the `report.html` file listed in your terminal. Under **Comparison**, you’ll see two prewritten versions of the code. The first passes **1 of 3** scenarios and the second passes **3 of 3**.

![Evalkit comparison showing two budget failures fixed and one opt-out scenario still passing](https://raw.githubusercontent.com/rowanhen/evalkit/main/docs/workers-comparison.png)

Select **Failed** beside **Queues a reminder once**, then open **Trace**. Both versions handle two delivery attempts and store one reminder. The first asks the model to confirm delivery and goes over budget. The second uses the database results directly and skips that call.

## How it runs offline

- **Cloudflare’s Vitest plugin** starts the Worker on your machine. Miniflare provides local D1 and KV storage. The demo blocks outbound requests from the Worker.
- **The AI SDK** executes the tools. A mock model supplies scripted replies and tool calls. The token counts and prices are simulated, so there’s no bill.
- **Evalkit** embeds both runs and the viewer in the HTML file. Open it directly in your browser, even offline.

## Run the same evals with your model

Set `AI_GATEWAY_API_KEY` in your environment and choose a model with tool calling and structured output. The Worker and database stay local. **Live requests send prompts to your provider and can incur charges.**

```sh
export EVAL_AGENT_MODEL="openai/gpt-5.4-mini"
node evalkit-workers/demo.mjs --live
```

This runs the three cases once and reports the actual results. [Use a direct AI SDK provider, run your own Node.js scenarios, or upgrade a 0.1 starter](https://github.com/rowanhen/evalkit/blob/main/docs/live.md).

## Test your own agent

Open `evalkit-workers/agent.worker.ts` and [add an order lookup that times out](https://github.com/rowanhen/evalkit/blob/main/docs/workers.md#add-a-scenario-to-the-starter). Then replace the sample agent with yours. Wrap its model with `traceModel` and pass `aiTools(ctx)` to `generateText` to test with mocked tools.

Run edited scenarios offline with Vitest. The offline comparison expects the original three scenarios.

```sh
npx vitest run --config evalkit-workers/vitest.config.ts
```

Add `.evalkit/` to `.gitignore`. Reports can include conversations, tool inputs, and application state.

[Workers and AI SDK guide](https://github.com/rowanhen/evalkit/blob/main/docs/workers.md) · [Node.js quick start](https://github.com/rowanhen/evalkit/blob/main/docs/node.md) · [CLI and reports](https://github.com/rowanhen/evalkit/blob/main/docs/cli.md) · [npm](https://www.npmjs.com/package/@leitware/evalkit)
