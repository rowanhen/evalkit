import { randomUUID } from 'node:crypto'
import { mkdir, writeFile, appendFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { compare, summary, writeReport, type Result, type Run } from '../index.js'
import { fmt, positive, type Command } from './context.js'
import { discover } from './discover.js'

function printResult(result: Result) {
	const ok = result.status === 'passed',
		color = process.stdout.isTTY && !process.env.NO_COLOR
	const label = result.status.toUpperCase().padEnd(12)
	console.log(
		'  ' +
			(color ? '\x1b[' + (ok ? 32 : 31) + 'm' + label + '\x1b[0m' : label) +
			result.id.padEnd(30) +
			result.durationMs +
			' ms',
	)
	for (const f of result.failures)
		console.log('              ' + f.code + '  ' + f.message + '  ' + f.evidence.join(' '))
}

export async function runScenarios(context: Command) {
	const { v, command, load, runs, dir, latest, emit } = context
	const { selected, target, redact } = await discover(context)
	const [first] = selected
	if (!first) throw Error('No matching scenarios')
	if (command === 'list')
		return emit(
			selected.map(({ id, name, tags }) => ({ id, name, tags })),
			selected.map((t) => t.id.padEnd(26) + t.name).join('\n'),
		)
	if (command === 'describe') {
		if (!target) throw Error('Expected an ID')
		const definition = Object.fromEntries(Object.entries(first).filter(([key]) => key !== 'run'))
		return emit(definition)
	}
	const baseline = v.against ? await load(v.against) : undefined
	const repeat = positive(v.repeat, 1),
		concurrency = positive(v.concurrency, v.live ? 1 : 4),
		timeoutMs = positive(v.timeout, 60000)
	const start = performance.now(),
		started = new Date().toISOString(),
		id = started.replace(/[:.]/g, '_') + '-' + randomUUID().slice(0, 8)
	const path = join(runs, id)
	await mkdir(path, { recursive: true, mode: 0o700 })
	const manifest = {
		schemaVersion: 1 as const,
		sourceCheckout:
			new URL('../cli.js', import.meta.url).href === pathToFileURL(resolve('dist/cli.js')).href,
		id,
		started,
		order: selected.map((t) => t.id),
		durationMs: 0,
	}
	const save = () => writeFile(join(path, 'manifest.json'), fmt(manifest))
	await save()
	const output = join(path, 'results.jsonl')
	await writeFile(output, '', { mode: 0o600 })
	const count = selected.length * repeat
	const results: Result[] = []
	let next = 0,
		writes = Promise.resolve()
	if (!v.json) console.log('\n  EVALKIT   ' + count + ' evaluations   ·   ' + id + '\n')
	const worker = async () => {
		while (next < count) {
			const index = next++
			const test = selected[Math.floor(index / repeat)]
			if (!test) throw Error('Missing scenario for iteration ' + index)
			const result = await test.run({
				iteration: (index % repeat) + 1,
				timeoutMs,
				cacheDir: v.live || v['no-cache'] ? false : join(dir, 'cache'),
				...(redact ? { redact } : {}),
			})
			results[index] = result
			writes = writes.then(() => appendFile(output, fmt(result) + '\n'))
			await writes
			if (!v.json) printResult(result)
		}
	}
	await Promise.all(Array.from({ length: Math.min(concurrency, count) }, worker))
	manifest.durationMs = Math.round(performance.now() - start)
	await save()
	const run: Run = { ...manifest, results }
	const report = v.out ?? join(path, 'report.html')
	await writeReport(run, report, baseline)
	await writeFile(latest + id, fmt({ id }))
	await rename(latest + id, latest)
	const s = summary(run)
	emit(
		{ ...s, report, ...(baseline ? { comparison: compare(run, baseline) } : {}) },
		'\n  ' +
			s.passed +
			'/' +
			s.total +
			' passed   ·   ' +
			s.durationMs +
			' ms   ·   ' +
			s.usage.hits +
			' cache hits   ·   ' +
			(s.usage.usd === null ? 'unpriced' : '$' + s.usage.usd.toFixed(5)) +
			'\n  ' +
			report +
			'\n',
	)
	if (s.errors || s.inconclusive) process.exitCode = 2
	else process.exitCode = s.failed ? 1 : 0
	return
}
