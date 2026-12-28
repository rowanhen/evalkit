import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { nextVersion } from './version.mjs'

const dry = process.argv.includes('--dry-run')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
if (pkg.name !== '@leitware/evalkit') throw Error('Unexpected package')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const head = git('rev-parse', 'HEAD')
const npm = (...args) => execFileSync('npm', args, { stdio: 'inherit' })
// Use the live dist-tag endpoint. A stale or missing package index must never
// cause an attempt to bootstrap an already published version.
const registry = await fetch('https://registry.npmjs.org/' + pkg.name + '/latest', {
  signal: AbortSignal.timeout(20000),
})
if (!registry.ok) throw Error('Could not read npm latest: ' + registry.status)
const metadata = await registry.json()
const latest = metadata.version
if (metadata.name !== pkg.name || !/^\d+\.\d+\.\d+$/.test(latest))
  throw Error('Registry did not return a stable Evalkit release')
function tagFor(version) {
  const name = 'v' + version
  return git('tag', '--list', name) === name ? git('rev-list', '-1', name) : null
}
const base = tagFor(latest) ?? metadata.gitHead
if (!base || !/^[0-9a-f]{40}$/.test(base))
  throw Error('Missing release tag or npm gitHead for ' + latest)
git('merge-base', '--is-ancestor', base, 'HEAD')
const commits = git('log', '--format=%B%x1e', base + '..HEAD')
  .split('\x1e')
  .filter(Boolean)
const version = nextVersion(latest, commits)
if (!version) {
  console.log('No releasable changes since v' + latest)
  process.exit(0)
}
if (tagFor(version)) throw Error('Release tag already exists: v' + version)
console.log('Planned release ' + pkg.name + '@' + version)
if (dry) process.exit(0)
if (
  process.env.GITHUB_REPOSITORY !== 'rowanhen/evalkit' ||
  process.env.GITHUB_REF !== 'refs/heads/main'
)
  throw Error('Use the main branch release workflow')
if (git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] !== head)
  throw Error('Newer commits are waiting on main')
if (version !== pkg.version) npm('version', version, '--no-git-tag-version', '--ignore-scripts')
npm('publish', '--access', 'public', '--provenance')
git('tag', 'v' + version, head)
git('push', 'origin', 'refs/tags/v' + version)
console.log('Published ' + pkg.name + '@' + version)
