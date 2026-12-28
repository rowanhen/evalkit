export function nextVersion(current, commits) {
  if (!/^\d+\.\d+\.\d+$/.test(current)) throw Error('Expected a stable npm version')
  const parts = current.split('.').map(Number)
  let level = 3
  for (const message of commits) {
    const match = /^([a-z]+)(?:\([^)]+\))?(!)?:\s+/.exec(message.trim())
    if (match?.[2] || /^BREAKING[ -]CHANGE:\s+/m.test(message)) level = 0
    else if (match?.[1] === 'feat') level = Math.min(level, 1)
    else if (['fix', 'perf'].includes(match?.[1])) level = Math.min(level, 2)
  }
  if (level === 3) return null
  return parts.map((v, i) => (i > level ? 0 : i === level ? v + 1 : v)).join('.')
}
