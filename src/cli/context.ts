import { parseArgs, inspect } from 'node:util'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Result, Run } from '../contracts.js'

const string = { type: 'string' } as const
const bool = { type: 'boolean' } as const
export function positive(raw: string | undefined, defaultValue: number) {
	const n = raw === undefined ? defaultValue : Number(raw)
	if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647)
		throw Error('Expected a positive integer, got ' + raw)
	return n
}
export const fmt = (x: unknown) => JSON.stringify(x)

export function readCommand() {
	const {
		values: v,
		positionals: [command, ...args],
	} = parseArgs({
		allowPositionals: true,
		options: {
			json: bool,
			help: bool,
			version: { ...bool, short: 'v' },
			skill: bool,
			workers: bool,
			agents: bool,
			live: bool,
			dir: string,
			run: string,
			id: string,
			tag: string,
			section: string,
			iteration: string,
			repeat: string,
			concurrency: string,
			timeout: string,
			against: string,
			failed: bool,
			'no-cache': bool,
			out: string,
		},
	})
	const dir = v.dir ?? '.evalkit',
		runs = join(dir, 'runs')
	const emit = (data: unknown, plain?: string) =>
		console.log(
			v.json
				? fmt(data)
				: (plain ??
						inspect(data, { depth: null, colors: process.stdout.isTTY, maxArrayLength: null })),
		)
	const latest = join(dir, 'latest.json')
	const pointer = async (path: string) => String(JSON.parse(await readFile(path, 'utf8')).id)
	async function load(id?: string): Promise<Run> {
		id = id ?? (await pointer(latest))
		if (!/^[0-9T_Z-]+-[a-f0-9]{8}$/.test(id)) throw Error('Invalid run ID: ' + id)
		const path = join(runs, id)
		const manifest = JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8'))
		if (manifest.schemaVersion !== 1) throw Error('Unsupported run format')
		const results = (await readFile(join(path, 'results.jsonl'), 'utf8'))
			.trim()
			.split('\n')
			.filter(Boolean)
			.map((row): Result => JSON.parse(row))
		return {
			...manifest,
			results: results.sort(
				(a, b) =>
					manifest.order.indexOf(a.id) - manifest.order.indexOf(b.id) || a.iteration - b.iteration,
			),
		}
	}

	return { v, command, args, dir, runs, emit, latest, load, pointer }
}
export type Command = ReturnType<typeof readCommand>
