import { key, compare, summary } from '../results.js'
import type { Run } from '../contracts.js'

const payload = document.getElementById('data')?.textContent
if (!payload) throw Error('Missing embedded evaluation data')
export const { run, baseline }: { run: Run; baseline?: Run } = JSON.parse(payload)
export const diff = baseline ? compare(run, baseline) : null
export const current = new Map(run.results.map((r) => [key(r), r]))
export const previous = new Map(baseline?.results.map((r) => [key(r), r]))
export const stats = summary(run)
export const archived = run.results.every((r) => r.recordedAt)
export const measured = run.results.some((r) => r.spans.some((s) => s.usage))
export const observed = run.results.some((r) => r.spans.some((s) => s.observed))
export const toolCount = run.results.reduce(
	(sum, r) => sum + r.spans.filter((s) => s.type === 'tool').length,
	0,
)
export const turnCount = run.results.reduce(
	(sum, r) => sum + r.spans.filter((s) => s.type === 'agent' && !s.parentId).length,
	0,
)
export const suite =
	new Set(run.results.map((r) => r.suite)).size === 1 ? run.results[0]?.suite : 'All suites'
export const stamp = new Date(
	archived ? (run.results[0]?.recordedAt ?? run.started) : run.started,
).toLocaleString('en-US', {
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
})
