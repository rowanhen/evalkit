import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
	Breadcrumb,
	Button,
	DataTable,
	KeyframeryProvider,
	Stat,
	StatGroup,
	Typography,
	type DataTableProps,
} from '@leitware/composables'
import { Download, Layers } from 'lucide-react'
import { key, changes, type ComparisonRow } from '../results.js'
import type { Result } from '../contracts.js'
import { Pages, Coverage, UsageView, CheckSummary, ms, tokens, usd } from './ui.js'
import { evaluationColumns, comparisonColumns } from './columns.js'
import {
	run,
	baseline,
	current,
	previous,
	diff as comparisonData,
	stats,
	archived,
	measured,
	observed,
	turnCount,
	toolCount,
	suite,
	stamp,
} from './report-data.js'
import { Detail } from './detail.js'
import '@leitware/composables/styles.css'
import './style.css'

const diff = comparisonData

function download() {
	const a = document.createElement('a')
	a.href = URL.createObjectURL(
		new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }),
	)
	a.download = run.id + '.json'
	a.click()
	setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// Retain the library's controlled table state across detail navigation.
function useTableState<Row>(initialSort: DataTableProps<Row>['sort'] = null) {
	const [search, onSearchChange] = useState('')
	const [filters, onFiltersChange] = useState<Record<string, string[]>>({})
	const [sort, onSortChange] = useState(initialSort)
	const [hiddenColumns, onHiddenColumnsChange] = useState<string[]>([])
	const [page, onPageChange] = useState(1)
	const [pageSize, onPageSizeChange] = useState(25)
	return {
		search,
		onSearchChange,
		filters,
		onFiltersChange,
		sort,
		onSortChange,
		hiddenColumns,
		onHiddenColumnsChange,
		page,
		onPageChange,
		pageSize,
		onPageSizeChange,
		pageSizes: [25, 50, 100],
		selectable: false,
		searchPlaceholder: 'Search evaluations',
		emptyTitle: 'No matching evaluations',
	}
}
function Summary() {
	return (
		<StatGroup className="metrics" gridClassName="metricsRow">
			<Stat label="Passed" value={stats.passed} formatValue={(n) => n + ' of ' + stats.total} />
			{stats.failed > 0 && <Stat label="Failed" value={stats.failed} />}
			{stats.errors + stats.inconclusive > 0 && (
				<Stat label="Unresolved" value={stats.errors + stats.inconclusive} />
			)}
			{measured && !stats.usage.incomplete ? (
				<>
					<Stat
						label="Tokens"
						value={stats.usage.input + stats.usage.output}
						formatValue={() => tokens(stats.usage)}
					/>
					<Stat
						label={run.fixturePricing ? 'Fixture cost' : 'Est. cost'}
						value={stats.usage.usd ?? 0}
						formatValue={() => usd(stats.usage.usd)}
					/>
				</>
			) : (
				<>
					<Stat label="Turns" value={turnCount} />
					<Stat label="Tool calls" value={toolCount} />
					{stats.modelCalls !== null && stats.modelCalls > 0 && (
						<Stat label="Model calls" value={stats.modelCalls} />
					)}
				</>
			)}
			{!archived && <Stat label="Time" value={stats.durationMs} formatValue={ms} />}
		</StatGroup>
	)
}

function App() {
	const [selection, setSelection] = useState<{ result: Result; scrollY: number }>()
	const active = selection?.result
	const [tab, setTab] = useState('Evaluations')
	const evaluations = useTableState<Result>({ id: 'status', direction: 'ascending' })
	const comparison = useTableState<ComparisonRow>()
	function open(r: Result) {
		setSelection({ result: r, scrollY: window.scrollY })
		window.scrollTo(0, 0)
	}
	function close() {
		const scrollY = selection?.scrollY ?? 0
		setSelection(undefined)
		requestAnimationFrame(() => window.scrollTo(0, scrollY))
	}
	const before = active && previous.get(key(active)) === active
	const visibleColumns = evaluationColumns(open)
	const changesColumns = comparisonColumns(open)
	const currentVersion = baseline ? 'After' : 'Run'
	const pages = {
		Evaluations: (
			<DataTable
				{...evaluations}
				className="cases"
				onClick={(e) => {
					const target = e.target
					if (!(target instanceof Element) || target.closest('button')) return
					const id = target.closest('tr')?.dataset.row
					const result = id && current.get(id)
					if (result) open(result)
				}}
				label="Evaluations"
				data={run.results}
				columns={visibleColumns}
				getRowId={key}
			/>
		),
		...(diff
			? {
					Comparison: (
						<DataTable
							{...comparison}
							label="Comparison"
							className="comparisons"
							data={diff.rows}
							columns={changesColumns}
							getRowId={(r) => r.key}
							toolbar={
								<Typography variant="caption-100" className="summaryText">
									{changes
										.filter((c) => diff[c].length)
										.map((c) => diff[c].length + ' ' + c)
										.join(' · ')}
									{diff.usdDelta
										? ' · ' +
											usd(Math.abs(diff.usdDelta)) +
											(diff.usdDelta < 0 ? ' less' : ' more') +
											' across ' +
											diff.matched +
											' matched'
										: ''}
								</Typography>
							}
						/>
					),
				}
			: {}),
		'Tool coverage': <Coverage run={run} />,
		...(observed ? { Checks: <CheckSummary results={run.results} /> } : {}),
		...(measured
			? { Usage: <UsageView results={run.results} fixturePricing={!!run.fixturePricing} /> }
			: {}),
	}
	return (
		<KeyframeryProvider speed="fast">
			<header>
				<div className="bar">
					<Breadcrumb
						items={[
							{
								label: (
									<Typography as="span" variant="heading-100" className="brand">
										<Layers size={16} />
										Evalkit
									</Typography>
								),
							},
							{ label: suite },
						]}
					/>
					<Typography variant="caption-100" as="span" className="right" title={run.id}>
						{stamp}
					</Typography>
					<Button size="sm" variant="ghost" onClick={download}>
						<Download />
						Export JSON
					</Button>
				</div>
			</header>
			<main>
				{active ? (
					<Detail
						r={active}
						source={before && baseline ? baseline : run}
						close={close}
						version={before ? 'Before' : currentVersion}
					/>
				) : (
					<>
						<div className="headline">
							<Typography as="h1" variant="heading-300">
								Evaluation report
							</Typography>
							<Summary />
							{diff && (
								<Button
									className="right"
									size="sm"
									variant="ghost"
									onClick={() => setTab('Comparison')}
								>
									{diff.improved.length} improved · {diff.regressed.length} regressed
								</Button>
							)}
						</div>
						<Pages name="Report sections" pages={pages} tab={tab} set={setTab} />
					</>
				)}
			</main>
		</KeyframeryProvider>
	)
}
const mount = document.getElementById('app')
if (!mount) throw Error('Missing report viewer root')
createRoot(mount).render(<App />)
