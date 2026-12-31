import { mkdir, copyFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join } from 'node:path'
import { initWorkerStarter } from './worker-starter.js'
import type { Command } from './context.js'

export async function init({ v, command, emit }: Command) {
	const created: string[] = []
	async function installFile(source: string, target: string) {
		await copyFile(new URL('../../' + source, import.meta.url), target, constants.COPYFILE_EXCL)
		created.push(target)
	}
	let info: { devDependencies?: string[]; run?: string } = {}
	if (command === 'init' && (v.workers || v.agents)) {
		info = await initWorkerStarter(!!v.agents, created)
	} else if (command === 'init' && v.live) {
		info = { devDependencies: ['ai@^7.0.187'], run: 'npx evalkit run --live' }
		await mkdir('evalkit-live')
		await installFile('examples/workers/model.ts', 'evalkit-live/model.ts')
		await installFile('examples/live-starter.eval.ts', 'evalkit-live/starter.eval.ts')
	} else if (command === 'init') {
		await mkdir('evals', { recursive: true })
		await installFile('examples/starter.eval.ts', 'evals/starter.eval.ts')
	}
	if (command === 'skill' || v.skill) {
		const path = '.agents/skills/evalkit'
		await mkdir(path, { recursive: true })
		await installFile('skills/evalkit/SKILL.md', join(path, 'SKILL.md'))
	}
	return emit({ created, ...info })
}
