import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tsImport } from 'tsx/esm/api'
import type { LiveModelFactory, LiveProvider } from '../ai.js'
import type { Evaluation } from '../contracts.js'
import type { Command } from './context.js'

export async function discover({ v, command, args, load }: Command) {
	const target = command === 'describe' ? args.shift() : v.id
	const folder = v.live ? 'evalkit-live' : 'evals'
	if (v.live && !existsSync(folder) && (!args.length || command === 'run'))
		throw Error('Run evalkit init --live first to create the Node.js starter in evalkit-live/.')
	const files = args.length
		? args
		: (await readdir(folder, { recursive: true }))
				.filter((f) => f.endsWith('.eval.ts'))
				.sort()
				.map((f) => join(folder, f))
	let createModel: LiveModelFactory = () => {
		throw Error('Create the live model inside createAgent so listing scenarios stays offline.')
	}
	let redact: ((key: string, value: unknown) => unknown) | undefined
	if (v.live && command === 'run') {
		const { liveSettings, redactKey } = await import('../ai.js')
		const config = await tsImport(pathToFileURL(resolve(folder, 'model.ts')).href, import.meta.url)
		const provider: LiveProvider = config.provider ?? config.default?.provider
		if (typeof provider?.createModel !== 'function')
			throw Error('Export a provider with createModel from evalkit-live/model.ts.')
		const { modelId, apiKey } = liveSettings(provider, process.env)
		createModel = () => provider.createModel(modelId, apiKey)
		redact = redactKey(apiKey)
		console.error('Live evals · ' + modelId + ' · provider charges may apply')
	}
	const tests: Evaluation[] = []
	for (const file of files) {
		const mod = await tsImport(pathToFileURL(resolve(file)).href, import.meta.url)
		const entry = mod.default?.default ?? mod.default
		if (v.live && typeof entry !== 'function')
			throw Error(
				file + ' must default-export a scenario factory accepting createModel for --live.',
			)
		const items = v.live ? await entry(createModel) : entry
		if (!Array.isArray(items) || items.some((t) => typeof t?.run !== 'function'))
			throw Error(
				file +
					(v.live
						? ' must return an array of scenarios'
						: ' must default-export an array of scenarios'),
			)
		tests.push(...items)
	}
	if (new Set(tests.map((t) => t.id)).size !== tests.length) throw Error('Duplicate scenario IDs')
	const failed = v.failed
		? new Set((await load(v.run)).results.filter((r) => r.status !== 'passed').map((r) => r.id))
		: undefined
	const selected = tests.filter(
		(t) =>
			(!target || target === t.id) &&
			(!v.tag || t.tags.includes(v.tag)) &&
			(!failed || failed.has(t.id)),
	)

	return { selected, target, redact }
}
