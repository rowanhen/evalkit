import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
if (tagFor(version) || metadata?.versions[version])
  throw Error('Release version already exists: ' + version)
console.log('Planned release ' + pkg.name + '@' + version)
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
if (version !== pkg.version) npm('version', version, '--no-git-tag-version', '--ignore-scripts')
npm('publish', '--access', 'public', '--provenance')
git('tag', 'v' + version, head)
git('push', 'origin', 'refs/tags/v' + version)
console.log('Published ' + pkg.name + '@' + version)
