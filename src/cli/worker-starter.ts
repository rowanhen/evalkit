import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const sharedDependencies = [
	'zod@4',
	'vitest@5',
	'@cloudflare/vitest-plugin@1',
	'@cloudflare/workers-types',
	'@types/node',
	'typescript',
]

function template(agents: boolean) {
	if (agents)
		return {
			source: 'examples/workers/agents',
			target: 'evalkit-agents',
			files: ['entry.ts', 'memory.worker.ts', 'vitest.config.ts', 'tsconfig.json'],
			info: {
				devDependencies: ['agents@^0.39.0', ...sharedDependencies],
				run: 'npx vitest run --config evalkit-agents/vitest.config.ts',
			},
		}
	return {
		source: 'examples/workers',
		target: 'evalkit-workers',
		files: [
			'agent.worker.ts',
			'model.ts',
			'runtime.ts',
			'vitest.live.config.ts',
			'entry.ts',
			'vitest.config.ts',
			'tsconfig.json',
			'cache.worker.ts',
			'demo.mjs',
		],
		info: {
			devDependencies: ['ai@^7.0.187', ...sharedDependencies],
			run: 'npx vitest run --config evalkit-workers/vitest.config.ts',
			demo: 'node evalkit-workers/demo.mjs',
			live: 'node evalkit-workers/demo.mjs --live',
		},
	}
}

export async function initWorkerStarter(agents: boolean, created: string[]) {
	const { source, target, files, info } = template(agents)
	await mkdir(target)
	for (const name of files) {
		const dest = join(target, name)
		const content = await readFile(new URL('../../' + source + '/' + name, import.meta.url), 'utf8')
		await writeFile(dest, content.replaceAll(source + '/*.worker.ts', target + '/*.worker.ts'), {
			flag: 'wx',
		})
		created.push(dest)
	}
	return info
}
