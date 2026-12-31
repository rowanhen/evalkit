import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { rm, chmod, readFile, writeFile, readdir } from 'node:fs/promises'
// Rebuild from source so a renamed module cannot survive in the npm tarball.
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
await rm('dist', { recursive: true, force: true })
const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
execFileSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], { stdio: 'inherit' })

const licenses = await Promise.all(
	[
		'react',
		'react-dom',
		'lucide-react',
		'@leitware/composables',
		'@ui-sdk/core',
		'@ui-sdk/react',
		'clsx',
		'tailwind-merge',
		'scheduler',
	].map(async (name) => {
		const folder = 'node_modules/' + name
		const filename = (await readdir(folder)).find((f) => /^license(\.md)?$/i.test(f))
		return name + '\n' + (await readFile(folder + '/' + filename, 'utf8'))
	}),
)
await Promise.all([
	build({
		entryPoints: ['src/viewer/app.tsx'],
		bundle: true,
		minify: true,
		target: 'es2022',
		outfile: 'dist/viewer.js',
		define: { 'process.env.NODE_ENV': '"production"' },
	}),
	writeFile('dist/notices.txt', licenses.join('\n').replaceAll('--', '—')),
	chmod('dist/cli.js', 0o755),
])
