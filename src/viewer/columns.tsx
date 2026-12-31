import { Badge, Typography, type DataTableColumn } from '@leitware/composables'
import { changes, type ComparisonRow } from '../results.js'
import type { Result } from '../contracts.js'
import { ActionButton, Outcome, Tags, options, ms, tokens, usd, title } from './ui.js'
import { archived, current, diff, measured, previous, run } from './report-data.js'

type Open = (result: Result) => void
const groups = [...new Set(run.results.flatMap((r) => r.tags))]
const repeated = [...current.values(), ...previous.values()].some((r) => r.iteration > 1)
const label = (r: Result) => r.name + (repeated ? ' · Attempt ' + r.iteration : '')
const statuses = ['error', 'failed', 'inconclusive', 'passed']

function costChange(n: number | null) {
	if (n === null) return '—'
	if (n === 0) return '$0.00'
	return (n < 0 ? '−' : '+') + usd(Math.abs(n))
}

function changeVariant(change: ComparisonRow['change']) {
	if (change === 'improved') return 'success'
	if (change === 'regressed') return 'destructive'
	return 'outline'
}

export function evaluationColumns(open: Open) {
	const columns: DataTableColumn<Result>[] = [
		{
			id: 'evaluation',
			header: 'Evaluation',
			hideable: false,
			searchable: true,
			accessor: (r) =>
				[
					r.name,
					r.id,
					r.description,
					...r.tags,
					...r.checks,
					...r.failures.map((f) => f.message),
				].join(' '),
			sortValue: (r) => r.name,
			cell: (r) => <ActionButton click={() => open(r)}>{label(r)}</ActionButton>,
		},
		{
			id: 'status',
			header: 'Status',
			hideable: false,
			sortValue: (r) => statuses.indexOf(r.status),
			filter: { options: options(statuses) },
			cell: (r) => <Outcome status={r.status} />,
		},
		{
			id: 'tags',
			header: 'Tags',
			filter: { options: options(groups) },
			cell: (r) => <Tags values={r.tags} />,
			hideBelow: 'sm',
		},
		{
			id: 'checks',
			header: 'Checks',
			align: 'end',
			accessor: (r) => r.grades.filter((g) => g.pass).length / r.checks.length,
			cell: (r) => r.grades.filter((g) => g.pass).length + ' / ' + r.checks.length,
			hideBelow: 'sm',
		},
		{
			id: 'turns',
			header: 'Turns',
			accessor: (r) => r.spans.filter((s) => s.type === 'agent' && !s.parentId).length,
			align: 'end',
			hideBelow: 'lg',
		},
		{
			id: 'tokens',
			header: 'Tokens',
			accessor: (r) => r.usage.input + r.usage.output,
			cell: (r) => (r.usage.incomplete ? '—' : tokens(r.usage)),
			align: 'end',
			hideBelow: 'md',
		},
		{
			id: 'usd',
			header: run.fixturePricing ? 'Fixture cost' : 'Est. cost',
			accessor: (r) => r.usage.usd ?? -1,
			cell: (r) => (r.usage.incomplete ? '—' : usd(r.usage.usd)),
			align: 'end',
			hideBelow: 'lg',
		},
		{
			id: 'durationMs',
			header: 'Duration',
			cell: (r) => ms(r.durationMs),
			align: 'end',
			hideBelow: 'md',
		},
	]
	const visibleColumns = columns.filter(
		(c) => (measured || !['tokens', 'usd'].includes(c.id)) && (!archived || c.id !== 'durationMs'),
	)
	if (!measured)
		visibleColumns.push({
			id: 'calls',
			header: 'Tool calls',
			accessor: (r) => r.spans.filter((s) => s.type === 'tool').length,
			align: 'end',
			hideBelow: 'md',
		})
	if (archived)
		visibleColumns.push({
			id: 'issue',
			header: 'Reason for failure',
			sortable: false,
			hideBelow: 'md',
			cell: (r) => {
				const why = r.grades.find((g) => !g.pass)?.reason
				if (!why) return '—'
				const problem = why.match(/(?:tone|resolution)\s*:\s*fail[^]*$/i)?.[0] ?? why
				return (
					<Typography title={why} variant="caption-100" className="issue">
						{problem}
					</Typography>
				)
			},
		})

	return visibleColumns
}

export function comparisonColumns(open: Open) {
	function resultLink(r: Result | undefined, version: string) {
		return (
			<>
				<Typography as="span" variant="caption-100" className="versionLabel">
					{version}{' '}
				</Typography>
				{r ? (
					<ActionButton label={version + ' · ' + label(r) + ' · ' + r.status} click={() => open(r)}>
						<Outcome status={r.status} />
					</ActionButton>
				) : (
					'—'
				)}
			</>
		)
	}
	const changesColumns: DataTableColumn<ComparisonRow>[] = [
		{
			id: 'evaluation',
			header: 'Evaluation',
			hideable: false,
			searchable: true,
			accessor: (r) => [r.name, r.key, r.reason].join(' '),
			sortValue: (r) => r.name,
			cell: (row) => {
				const r = current.get(row.key) ?? previous.get(row.key)
				if (!r) return row.name
				return <ActionButton click={() => open(r)}>{label(r)}</ActionButton>
			},
		},
		{
			id: 'change',
			header: 'Change',
			filter: { options: options(changes.filter((c) => diff?.[c].length)) },
			cell: (row) => (
				<Badge dot variant={changeVariant(row.change)}>
					{title(row.change)}
				</Badge>
			),
		},
		{
			id: 'before',
			header: 'Before',
			hideable: false,
			cell: (row) => resultLink(previous.get(row.key), 'Before'),
		},
		{
			id: 'after',
			header: 'After',
			hideable: false,
			cell: (row) => resultLink(current.get(row.key), 'After'),
		},
		{
			id: 'usdDelta',
			header: 'Cost change',
			cell: (r) => costChange(r.usdDelta),
			align: 'end',
			hideBelow: 'lg',
		},
		{
			id: 'reason',
			header: 'Reason or expected behaviour',
			hideable: false,
			sortable: false,
			cell: (row) => (
				<Typography variant="caption-100" className="reason">
					{row.change === 'improved' ? 'Before · ' : ''}
					{row.reason}
				</Typography>
			),
		},
	]

	return changesColumns
}
