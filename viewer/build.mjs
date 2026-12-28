import { build } from 'esbuild'
import { chmod, readFile, writeFile, readdir } from 'node:fs/promises'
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
    entryPoints: ['viewer/app.tsx'],
    bundle: true,
    minify: true,
    target: 'es2022',
    outfile: 'dist/viewer.js',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
  writeFile('dist/notices.txt', licenses.join('\n').replaceAll('--', '—')),
  chmod('dist/cli.js', 0o755),
])
