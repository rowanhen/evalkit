import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nextVersion } from './version.mjs'

const dry = process.argv.includes('--dry-run')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
if (pkg.name !== '@leitware/evalkit') throw Error('Unexpected package')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const head = git('rev-parse', 'HEAD')
const npm = (...args) => execFileSync('npm', args, { stdio: 'inherit' })
const registry = await fetch('https://registry.npmjs.org/' + encodeURIComponent(pkg.name), {
  signal: AbortSignal.timeout(20000),
})
if (!registry.ok && registry.status !== 404)
  throw Error('Could not read registry metadata: ' + registry.status)
const metadata = registry.ok ? await registry.json() : undefined
const latest = metadata?.['dist-tags']?.latest
if (metadata && !latest) throw Error('Registry package has no latest version')
function tagFor(version) {
  const name = 'v' + version
  return git('tag', '--list', name) === name ? git('rev-list', '-1', name) : null
}
let version = pkg.version
if (latest) {
  const base = tagFor(latest) ?? metadata.versions[latest].gitHead
  if (!base || !/^[0-9a-f]{40}$/.test(base))
    throw Error('Missing release tag or npm gitHead for ' + latest)
  git('merge-base', '--is-ancestor', base, 'HEAD')
  const commits = git('log', '--format=%B%x1e', base + '..HEAD')
    .split('\x1e')
    .filter(Boolean)
  version = nextVersion(latest, commits)
  if (!version) {
    console.log('No releasable changes since v' + latest)
    process.exit(0)
  }
}
// GitHub can have the first release before npm authorizes the new package.
const tag = tagFor(version)
const bootstrap = !latest && tag && version === '0.1.0'
if ((tag && !bootstrap) || metadata?.versions[version])
  throw Error('Release version already exists: ' + version)
console.log('Planned release ' + pkg.name + '@' + version)
let archive
if (bootstrap) {
  git('merge-base', '--is-ancestor', tag, head)
  const url =
    'https://github.com/rowanhen/evalkit/releases/download/v0.1.0/leitware-evalkit-0.1.0.tgz'
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
  if (!response.ok) throw Error('Could not fetch GitHub package: ' + response.status)
  archive = Buffer.from(await response.arrayBuffer())
  if (
    createHash('sha256').update(archive).digest('hex') !==
    'd5e193f30fb874a9ba07a5070d90bef5454cdd278a705f3a19ac807072b4058f'
  )
    throw Error('The first release archive changed')
  console.log('Verified the existing GitHub release archive')
}
if (dry) process.exit(0)
if (
  process.env.GITHUB_REPOSITORY !== 'rowanhen/evalkit' ||
  process.env.GITHUB_REF !== 'refs/heads/main'
)
  throw Error('Use the main branch release workflow')
if (!latest && !process.env.NODE_AUTH_TOKEN && process.env.GITHUB_EVENT_NAME === 'push') {
  console.log('First publication requires npm account approval. Waiting for bootstrap.')
  process.exit(0)
}
if (git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] !== head)
  throw Error('Newer commits are waiting on main')
if (archive) {
  const dir = mkdtempSync(join(tmpdir(), 'evalkit-publish-'))
  try {
    const file = join(dir, 'evalkit.tgz')
    writeFileSync(file, archive)
    npm('publish', file, '--access', 'public', '--ignore-scripts')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log('Published existing GitHub release ' + pkg.name + '@' + version)
  process.exit(0)
}
if (version !== pkg.version) npm('version', version, '--no-git-tag-version', '--ignore-scripts')
npm('publish', '--access', 'public', '--provenance')
git('tag', 'v' + version, head)
git('push', 'origin', 'refs/tags/v' + version)
console.log('Published ' + pkg.name + '@' + version)
