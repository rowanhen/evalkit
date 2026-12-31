# Working on Evalkit

Use Node.js 24 and npm 11 to match CI. From a fresh clone, run `npm ci`, then `npm test` to build the package, check TypeScript, and run the Node.js and Workers suites.

| Command | Purpose |
| --- | --- |
| `npm run demo:workers` | Compare three Workers scenarios with local D1, KV, and scripted AI SDK responses |
| `npm run test:agents` | Check state recovery, user isolation and scheduling with the Cloudflare Agents SDK |
| `npm run test:live` | Test both live starters against a local server with synthetic credentials |
| `npm run demo` | Compare two versions of a personal assistant over 15 scenarios |
| `npm run test:workers:report` | Check the Workers comparison offline in installed Chrome |
| `npm run test:report` | Check the assistant report and reduced motion in installed Chrome |
| `node --test scripts/version.test.mjs` | Check release version selection |
| `node scripts/test-package.mjs` | Install the built package in a clean project and exercise the CLI and starters |

In the assistant report, open **Comparison** and select the earlier failed result for `calendar.outage`. The agent claimed a booking after two failed lookups. Compare the corrected reply, then inspect `voice.shift` for the tone change after a report of data loss. The AI SDK executes the tool loops with scripted model, user, and judge responses. The demo uses estimated token counts with zero rates.

The HTML report bundles React and LEITWARE Composables. Use the existing table, message, trace, and tab components when changing the viewer. Check keyboard navigation, narrow screens, and reduced motion in the offline report.

## Releases

Use Conventional Commits. A `fix` or `perf` commit selects a patch, `feat` selects a minor version, and a breaking change selects a major version. A `docs` commit alone does not publish a package. Use `npm run release:plan` with full Git history to preview the version.

Pull requests run [CI](.github/workflows/ci.yml). The [release workflow](.github/workflows/release.yml) runs CI for package changes on `main`, publishes eligible releases to npm with provenance, and pushes the matching Git tag.
