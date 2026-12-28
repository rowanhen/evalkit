import { createRoot } from 'react-dom/client'
import { useState, useRef } from 'react'
import {
  Badge,
  Breadcrumb,
  Button,
  DataTable,
  KeyframeryProvider,
  Stat,
  StatGroup,
  Typography,
  type DataTableColumn,
  type DataTableProps,
} from '@leitware/composables'
import { Download, Layers } from 'lucide-react'
import { key, compare, changes, summary, type ComparisonRow } from '../src/results.js'
import type { Run, Result } from '../src/types.js'
import {
  Outcome,
  Link,
  Pages,
  Tags,
  Coverage,
  UsageView,
  CheckSummary,
  ms,
  tokens,
  usd,
  title,
  options,
} from './ui.js'
import { Detail } from './detail.js'
import '@leitware/composables/styles.css'
import './style.css'

const { run, baseline } = JSON.parse(document.getElementById('data')!.textContent!) as {
  run: Run
  baseline?: Run
}
const costChange = (n: number | null) =>
  n === null ? '—' : n === 0 ? '$0.00' : (n < 0 ? '−' : '+') + usd(Math.abs(n))
const diff = baseline ? compare(run, baseline) : null
const current = new Map(run.results.map((r) => [key(r), r]))
const previous = new Map(baseline?.results.map((r) => [key(r), r]))
const stats = summary(run)
const archived = run.results.every((r) => r.recordedAt)
const measured = run.results.some((r) => r.spans.some((s) => s.usage))
const observed = run.results.some((r) => r.spans.some((s) => s.observed))
const toolCount = run.results.reduce(
  (sum, r) => sum + r.spans.filter((s) => s.type === 'tool').length,
  0,
)
const turnCount = run.results.reduce(
  (sum, r) => sum + r.spans.filter((s) => s.type === 'agent' && !s.parentId).length,
  0,
)
const suite =
  new Set(run.results.map((r) => r.suite)).size === 1 ? run.results[0]?.suite : 'All suites'
const groups = [...new Set(run.results.flatMap((r) => r.tags))]
const stamp = new Date(archived ? run.results[0]!.recordedAt! : run.started).toLocaleString(
  'en-US',
  {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  },
)
const repeated = [...current.values(), ...previous.values()].some((r) => r.iteration > 1)
const label = (r: Result) => r.name + (repeated ? ' · Attempt ' + r.iteration : '')
const statuses = ['error', 'failed', 'inconclusive', 'passed']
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
  const [active, setActive] = useState<Result>()
  const [tab, setTab] = useState('Evaluations')
  const evaluations = useTableState<Result>({ id: 'status', direction: 'ascending' })
  const comparison = useTableState<ComparisonRow>()
  const scroll = useRef(0)
  function open(r: Result) {
    scroll.current = window.scrollY
    setActive(r)
    window.scrollTo(0, 0)
  }
  function close() {
    setActive(undefined)
    requestAnimationFrame(() => window.scrollTo(0, scroll.current))
  }
  const before = active && previous.get(key(active)) === active
  function resultLink(r: Result | undefined, version: string) {
    return (
      <>
        <Typography as="span" variant="caption-100" className="versionLabel">
          {version}{' '}
        </Typography>
        {r ? (
          <Link label={version + ' · ' + label(r) + ' · ' + r.status} click={() => open(r)}>
            <Outcome status={r.status} />
          </Link>
        ) : (
          '—'
        )}
      </>
    )
  }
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
      cell: (r) => <Link click={() => open(r)}>{label(r)}</Link>,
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
  const changesColumns: DataTableColumn<ComparisonRow>[] = [
    {
      id: 'evaluation',
      header: 'Evaluation',
      hideable: false,
      searchable: true,
      accessor: (r) => [r.name, r.key, r.reason].join(' '),
      sortValue: (r) => r.name,
      cell: (row) => {
        const r = (current.get(row.key) ?? previous.get(row.key))!
        return <Link click={() => open(r)}>{label(r)}</Link>
      },
    },
    {
      id: 'change',
      header: 'Change',
      filter: { options: options(changes.filter((c) => diff?.[c].length)) },
      cell: (row) => (
        <Badge
          dot
          variant={
            row.change === 'improved'
              ? 'success'
              : row.change === 'regressed'
                ? 'destructive'
                : 'outline'
          }
        >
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
            source={before ? baseline! : run}
            close={close}
            version={before ? 'Before' : baseline ? 'After' : 'Run'}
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
createRoot(document.getElementById('app')!).render(<App />)
