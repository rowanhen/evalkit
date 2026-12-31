# Working on Evalkit

Read the [repository map](README.md#working-in-this-repository) and [contributor guide](CONTRIBUTING.md) first. Use Node.js 24, npm and the committed lockfile.

## Where to make a change

- Start with a public entry point in `package.json`. Keep the shared types in `src/contracts.ts` and scenario builders in `src/engine.ts`. Both Node and Workers use `src/execution.ts` to run scenarios. Keep Node-only dependencies out of the Worker import graph.
- Put reusable scenario helpers in `src/scenarios/`. Extend the existing checks, tools or model adapters before introducing a second implementation.
- Keep command routing in `src/cli.ts` and command behaviour in `src/cli/`. Edit starter files in `examples/`. The CLI copies them into consumer projects. Keep `evals/` as a thin discovery entry point.
- Derive comparisons, coverage and totals from `src/results.ts`. The CLI and the offline viewer share those calculations. Use Composables for the viewer in `src/viewer/`.
- Keep repeatable operations in `scripts/` behind npm scripts. Document an intentional new root in `.project-rules.json`. Use Git history for older versions.

## Local data

Only run trusted scenarios. Use offline fixtures by default. A live run sends data to a provider and may incur charges. Keep credentials, saved runs and caches out of Git. Preserve existing `.evalkit/` history. Use a disposable checkout for checks if the current latest run needs to stay selected.

Builds replace `dist/`. Keep one-off reports, drafts and comparison files outside the checkout. With the shared rules installed, use `project-rules session <name>` for scratch work.

## Before handoff

- Test behaviour through public exports. Keep runtime cases in named suites with “when …, …” cases and compile-time examples in `tests/*.types.ts`. Verify generated starters through the packed install.
- Run `npm run verify`. For viewer changes, run both browser checks in [Contributing](CONTRIBUTING.md).
- With the shared rules installed, run `project-rules check`, inspect the staged diff and run `project-rules check --staged` before committing. Keep publication in the existing release workflow.
