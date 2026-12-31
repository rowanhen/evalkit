# Working on Evalkit

Use Node.js 24 and npm 11 to match CI. See the [repository map](README.md#working-in-this-repository) to find the owner of a change.

```sh
npm ci
npm run verify
```

`verify` checks formatting, rebuilds the SDK and viewer, type-checks the code, runs the Node.js, Workers and Agents suites, exercises the live adapters against a local server, checks release versioning and installs the packed SDK in a temporary consumer project. You do not need provider credentials.

## Focused checks

| Command | Purpose |
| --- | --- |
| `npm run format` | Apply the repository’s Oxfmt settings to TypeScript and JavaScript |
| `npm test` | Build and run the type checks and runtime suites |
| `npm run demo:workers` | Compare three Workers scenarios with local D1, KV, and scripted AI SDK responses |
| `npm run test:agents` | Check state recovery, user isolation and scheduling with the Cloudflare Agents SDK |
| `npm run test:live` | Test both live starters against a local server with synthetic credentials |
| `npm run demo` | Compare two versions of a personal assistant over 15 scenarios |
| `npm run test:workers:report` | Check the Workers comparison offline in installed Chrome |
| `npm run test:report` | Check the assistant report and reduced motion in installed Chrome |
| `node --test scripts/version.test.mjs` | Check release version selection |
| `npm run test:package` | Build and install the package in a clean project and exercise the CLI and starters |

The build replaces `dist/`. Tests and demos can update `.evalkit/latest.json`. Keep saved runs private and use a disposable checkout if you need to preserve the current selection. Use a separate session folder for one-off exports. Only add files to `examples/` that should ship in the npm package.

## Checking the viewer

In the assistant report, open **Comparison** and select the earlier failed result for `calendar.outage`. The agent claimed a booking after two failed lookups. Compare the corrected reply, then inspect `voice.shift` for the tone change after a report of data loss. The AI SDK executes the tool loops with scripted model, user, and judge responses. The demo uses estimated token counts with zero rates.

The HTML report bundles React and LEITWARE Composables. Use the existing table, message, trace, and tab components when changing the viewer. Check keyboard navigation, narrow screens, and reduced motion in the offline report.

## Releases

Use Conventional Commits. A `fix` or `perf` commit selects a patch, `feat` selects a minor version, and a breaking change selects a major version. A `docs` commit alone does not publish a package. Use `npm run release:plan` with full Git history to preview the version.

Pull requests run [CI](.github/workflows/ci.yml). The [release workflow](.github/workflows/release.yml) runs CI for package changes on `main`, publishes eligible releases to npm with provenance, and pushes the matching Git tag.
