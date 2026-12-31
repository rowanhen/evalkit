# Inspect and compare runs

The CLI reads results from both the [Workers Vitest reporter](workers.md) and the [Node.js runner](node.md). Run these commands from the same project directory as your tests. Use `npx evalkit --help` to see every option.

For [Cloudflare Agents SDK tests](agents.md), run `npx evalkit init --agents` and `npx vitest run --config evalkit-agents/vitest.config.ts`. Inspect a saved turn with `npx evalkit inspect memory.restart --section state`.

## Choose a model

Run the Workers starter offline with `node evalkit-workers/demo.mjs`, or append `--live` for a single pass with your own model. For Node.js, use `npx evalkit init --live` to create `evalkit-live/`. Use `list --live` and `describe ID --live` to inspect cases. Use `run --live` to send provider requests. The [live guide](live.md) covers credentials, cost, and switching providers.

## Find a failure

After the Workers demo, these commands show the latest run, the reminder tool calls, and the IDs of earlier runs.

```sh
npx evalkit summary
npx evalkit inspect scheduled.retry --section tools
npx evalkit history
```

The demo’s latest run passes. Use `npx evalkit failures --run ID` with the earlier ID to see the two budget failures. Select a result in the HTML report for the conversation, trace, and state. In a comparison, open the **Before** or **After** status for the version you want.

| Command | What it shows |
| --- | --- |
| `summary` | Totals, model calls, and usage |
| `failures` | Failed, inconclusive, and errored scenarios |
| `inspect ID` | One scenario. Add `--section messages`, `spans`, `tools`, `grades`, `state`, `usage`, or `failures`. |
| `coverage` | Tool coverage across the run |
| `report --out review.html` | A portable copy of the selected run |

Append `--run ID` to select a saved run, `--iteration N` to inspect a specific repetition, or `--json` for machine-readable output. Keep imported scenario files free of console output when consuming JSON.

## Compare two runs

Save the current run as a baseline with `npx evalkit baseline save`. Change the agent, then run the same scenarios again. For the Workers starter, use the following commands.

```sh
npx vitest run --config evalkit-workers/vitest.config.ts
npx evalkit compare
```

To compare with any earlier run, replace `ID` with its ID from `history`.

```sh
npx evalkit compare --against ID
npx evalkit report --against ID --out comparison.html
```

Evalkit matches each scenario by ID and iteration. A move to passing counts as an improvement. A move away from passing counts as a regression. Other status changes, added cases, and removed cases appear separately. Cost differences cover matched cases only. Missing prices make the total difference unknown. Keep your prompts, fixtures, and model settings under version control so you can explain changes.

## Run Node.js scenarios

The CLI discovers `evals/**/*.eval.ts` or takes explicit paths. For Worker tests, use Vitest discovery and `-t` to filter by name. These commands use the [stock example](node.md#handle-a-tool-timeout).

```sh
npx evalkit list
npx evalkit describe stock.timeout
npx evalkit run --id stock.timeout
npx evalkit run --repeat 5 --concurrency 2 --no-cache
```

Use `run --failed --run ID` to retry the failures from a particular run. Use `run --against ID` for a full comparison. The default timeout is 60 seconds per scenario. Forward `ctx.signal` to integrations so they can cancel work. The CLI exits with 0 for success, 1 for failed assertions, or 2 for errors or inconclusive results.

To install the optional [coding-agent skill](../skills/evalkit/SKILL.md), run `npx evalkit skill` or pass `--skill` during setup. This writes `.agents/skills/evalkit/SKILL.md` without replacing an existing file.

## Storage and privacy

Evalkit writes `manifest.json`, `results.jsonl`, and `report.html` under `.evalkit/runs/<id>/`. Results from CLI runs are appended as scenarios finish, so an interrupted run can be partial. Use `--dir` to change the storage location.

- **Reports** contain all captured data, including both runs in a comparison. **Export JSON** downloads the current run. The local store is unencrypted. Prefer synthetic data, ignore `.evalkit/` in Git, and review reports before sharing.
- **Caching** reuses successful structured judge and simulator responses by model key, role, prompt, and schema. Change the key when provider settings change. Agent and tool calls still execute. Use `--no-cache` for fresh samples or sensitive inputs. Programmatic Node.js runs can opt in with `scenario.run({ cacheDir: '.evalkit/cache' })`.
- **Redaction** with `scenario.run({ redact: (key, value) => … })` applies a JSON replacer to the returned result. It does not scrub separate caches, outbound requests, or arbitrary text inside strings.

[Back to Evalkit](../README.md)
