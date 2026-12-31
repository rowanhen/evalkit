#!/usr/bin/env node
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { compare, summary, coverage, writeReport, type ComparisonRow } from './index.js'
import { readCommand, fmt, positive, type Command } from './cli/context.js'
import { init } from './cli/init.js'
import { runScenarios } from './cli/run.js'

const help = `evalkit · Local agent evaluations

  init [--workers | --agents | --live] [--skill]  Create a starter and optional skill
  skill                                  Install the project skill only
  list [file...]                         Discover scenarios (default evals/**/*.eval.ts)
  describe ID [file...]                  Show intent, mocks and checks
  run [file...] [--id ID] [--tag TAG] [--failed] [--repeat N] [--concurrency N]
                [--timeout MS] [--no-cache] [--against RUN] [--out FILE]
  summary | failures | coverage          Query the latest run
  inspect ID [--section SECTION]         messages, spans, tools, grades, state, usage, failures
  history                                List saved runs
  baseline save                          Save the selected run as baseline
  compare [--against RUN]                Compare with baseline or a run ID
  report [--out FILE] [--against RUN]    Rebuild a portable report

  --live       Use evalkit-live/ factories for list, describe or run (paid model requests on run)
  --version    Show the installed version
  --json       Emit one JSON value        --dir DIR     Storage (default .evalkit)
  --run RUN    Read a saved run           --iteration N Select a repetition

Exit codes: 0 success, 1 failed checks, 2 error or inconclusive result.
Only load trusted scenario files. They run as local code.`

async function main() {
	const context = readCommand()
	const { v, command, emit, runs } = context
	if (v.version || command === 'version') {
		const { version } = JSON.parse(
			await readFile(new URL('../package.json', import.meta.url), 'utf8'),
		)
		if (typeof version !== 'string') throw Error('Missing Evalkit package version')
		return emit({ version }, version)
	}
	if (v.help || !command || command === 'help') return emit({ help }, help)
	if (v.live && !['init', 'list', 'describe', 'run'].includes(command))
		throw Error('Use --live with init, list, describe or run.')
	if (v.agents && (command !== 'init' || v.live || v.workers))
		throw Error('Use init --agents for the standalone Cloudflare Agents SDK starter.')
	if (v.workers && v.live && command === 'init')
		throw Error('Use init --workers for both Worker modes, or init --live for Node.js.')
	if (v.workers && command !== 'init')
		throw Error('Run Worker scenarios with Vitest or node evalkit-workers/demo.mjs --live.')

	if (command === 'skill' || command === 'init') return init(context)
	if (command === 'history') return emit((await readdir(runs)).sort().reverse())
	if (['run', 'list', 'describe'].includes(command)) return runScenarios(context)
	return query(context)
}

function comparisonLabel(row: ComparisonRow) {
	let cost = ''
	if (row.usdDelta)
		cost = '  ·  ' + (row.usdDelta < 0 ? '−' : '+') + '$' + Math.abs(row.usdDelta).toFixed(6)
	return (
		row.change.padEnd(11) +
		row.name +
		'  ·  ' +
		(row.before ?? '—') +
		' → ' +
		(row.after ?? '—') +
		cost +
		'\n             ' +
		row.reason
	)
}

async function query({ command, v, load, args, emit, dir, runs, pointer }: Command) {
	const queries = [
		'summary',
		'coverage',
		'failures',
		'inspect',
		'baseline',
		'compare',
		'report',
	] as const
	const queryName = queries.find((name) => name === command)
	if (!queryName) throw Error('Unknown command. Run evalkit --help')
	const run = await load(v.run)
	const selectedIteration = v.iteration
	switch (queryName) {
		case 'summary':
			return emit(summary(run))
		case 'coverage':
			return emit(coverage(run))
		case 'failures':
			return emit(
				run.results
					.filter((r) => r.status !== 'passed')
					.map(({ id, name, iteration, status, failures }) => ({
						id,
						name,
						iteration,
						status,
						failures,
					})),
			)
		case 'inspect': {
			const r = run.results.find(
				(item) => item.id === args[0] && item.iteration === positive(selectedIteration, 1),
			)
			if (!r) throw Error('Scenario or iteration missing from run')
			const section = v.section
			if (!section) return emit(r)
			if (section === 'tools') return emit(r.spans.filter((s) => s.type === 'tool'))
			if (
				section === 'messages' ||
				section === 'spans' ||
				section === 'grades' ||
				section === 'state' ||
				section === 'usage' ||
				section === 'failures'
			)
				return emit(r[section])
			throw Error('Unknown section')
		}
		case 'baseline':
			if (args[0] !== 'save') throw Error('Expected baseline save')
			await writeFile(join(dir, 'baseline.json'), fmt({ id: run.id }))
			return emit({ baseline: run.id })
		case 'compare': {
			const diff = compare(
				run,
				await load(v.against ?? (await pointer(join(dir, 'baseline.json')))),
			)
			return emit(diff, diff.rows.map(comparisonLabel).join('\n'))
		}
		case 'report': {
			const report = v.out ?? join(runs, run.id, 'report.html')
			await writeReport(run, report, v.against ? await load(v.against) : undefined)
			return emit({ report }, report)
		}
		default:
			throw Error('Unhandled query ' + queryName)
	}
}
main().catch((e: unknown) => {
	const error = e instanceof Error ? e.message : String(e)
	if (process.argv.includes('--json')) console.log(fmt({ error }))
	else console.error('evalkit: ' + error)
	process.exitCode = 2
})
