import {
	Badge,
	Button,
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
	TableCell,
	Tabs,
	CodeBlock,
	EmptyTableState,
	Typography,
} from '@leitware/composables'
import type { ReactNode } from 'react'
import type { Usage, Result, Run, Span } from '../contracts.js'
import { sumUsage } from '../usage.js'
import { coverage } from '../results.js'

export const fmt = (v: number) => v.toLocaleString('en-US')
export const tokens = (u: Usage) => (u.incomplete ? 'Incomplete' : fmt(u.input + u.output))
export const ms = (n: number) =>
	n >= 1000 ? (n / 1000).toFixed(2) + ' s' : Math.round(n * 10) / 10 + ' ms'
export function usd(n: number | null) {
	if (n === null) return 'Unpriced'
	if (n === 0) return '$0.00'
	return n < 0.00001 ? '<$0.00001' : '$' + n.toFixed(5)
}
export const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const options = (values: readonly string[]) =>
	values.map((value) => ({ value, label: title(value) }))
export function Outcome({ status }: { status: Result['status'] | Span['status'] }) {
	const pass = status === 'passed' || status === 'ok',
		problem = status === 'failed' || status === 'error'
	const other = problem ? 'destructive' : 'secondary'
	return (
		<Badge dot variant={pass ? 'success' : other}>
			{title(status)}
		</Badge>
	)
}
export function Tags({ values }: { values: string[] }) {
	return values.length ? (
		<div className="tags">
			{values.map((t) => (
				<Badge key={t} variant="outline">
					{t}
				</Badge>
			))}
		</div>
	) : (
		<Typography variant="caption-100" as="span">
			—
		</Typography>
	)
}
export function Pages({
	name,
	pages,
	tab,
	set,
}: {
	name: string
	pages: Record<string, ReactNode>
	tab: string
	set: (t: string) => void
}) {
	return (
		<Tabs
			ariaLabel={name}
			value={tab}
			onValueChange={(v) => v && set(v)}
			items={Object.entries(pages).map(([label, content]) => ({
				label,
				value: label,
				content,
			}))}
		/>
	)
}
function Readings({
	head,
	rows,
	note,
}: {
	head: string[]
	rows: { id: string; cells: ReactNode[] }[]
	note: string
}) {
	return (
		<>
			<Typography variant="caption-100" className="tableNote">
				{note}
			</Typography>
			<Table className="readings">
				<TableHeader>
					<TableRow>
						{head.map((h) => (
							<TableHead key={h}>{h}</TableHead>
						))}
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.length ? (
						rows.map((row) => (
							<TableRow key={row.id}>
								{row.cells.map((v, i) => (
									<TableCell key={head[i]}>{v}</TableCell>
								))}
							</TableRow>
						))
					) : (
						<EmptyTableState colSpan={head.length} title="No matching records" />
					)}
				</TableBody>
			</Table>
		</>
	)
}
export function Json({ data }: { data: unknown }) {
	return (
		<CodeBlock className="json" lineNumbers={false}>
			{JSON.stringify(data, null, 2) ?? 'null'}
		</CodeBlock>
	)
}
export function CheckSummary({ results }: { results: Result[] }) {
	const groups = new Map<string, { pass: number; failed: number; missing: number }>()
	for (const result of results) {
		const grades = new Map<string, boolean>()
		for (const grade of result.grades)
			if (!grades.has(grade.name)) grades.set(grade.name, grade.pass)
		for (const name of result.checks) {
			const stats = groups.get(name) ?? { pass: 0, failed: 0, missing: 0 }
			const passed = grades.get(name)
			if (passed === undefined) stats.missing++
			else if (passed) stats.pass++
			else stats.failed++
			groups.set(name, stats)
		}
	}
	return (
		<Readings
			note={
				results.every((r) => r.recordedAt)
					? 'Saved checks and judge verdicts from the original run. No new model calls.'
					: 'Checks are grouped by name across all conversations.'
			}
			head={['Check', 'Passed', 'Failed', 'No verdict']}
			rows={[...groups].map(([name, g]) => ({
				id: name,
				cells: [
					name,
					<Badge key="passed" variant="success" dot>
						{String(g.pass)}
					</Badge>,
					g.failed ? (
						<Badge key="failed" dot variant="destructive">
							{String(g.failed)}
						</Badge>
					) : (
						0
					),
					g.missing,
				],
			}))}
		/>
	)
}
export function UsageView({
	results,
	fixturePricing,
}: {
	results: Result[]
	fixturePricing: boolean
}) {
	const groups = new Map<string, Usage[]>()
	for (const s of results.flatMap((r) => r.spans))
		if (s.usage) {
			const label = title(s.type) + ' · ' + s.name
			const usages = groups.get(label) ?? []
			usages.push(s.usage)
			groups.set(label, usages)
		}
	return (
		<Readings
			note={
				fixturePricing
					? 'Scripted usage and fixture rates. No provider charges. Cached input is included in input.'
					: 'Provider cache reads are included in input. Local hits use no new tokens.'
			}
			head={[
				'Source',
				'Calls',
				'Input',
				'Cached input',
				'Output',
				'Local hits',
				fixturePricing ? 'Fixture cost' : 'Est. cost',
			]}
			rows={[...groups].map(([id, usages]) => {
				const u = sumUsage(usages)
				return {
					id,
					cells: [
						id,
						usages.length - u.hits,
						fmt(u.input),
						fmt(u.cachedInput),
						fmt(u.output),
						u.hits,
						usd(u.usd),
					],
				}
			})}
		/>
	)
}
export function Coverage({ run }: { run: Run }) {
	const list = coverage(run)
	return (
		<Readings
			note={
				list.filter((t) => t.calls).length +
				' of ' +
				list.length +
				' tools exercised · Injected faults are intentional test conditions.'
			}
			head={['Tool', 'Calls', 'Successful', 'Injected faults', 'Errors']}
			rows={list.map((t) => ({
				id: t.name,
				cells: [
					<Badge key="tool" variant="outline">
						{t.name}
					</Badge>,
					t.calls,
					t.ok,
					t.faults,
					t.errors,
				],
			}))}
		/>
	)
}
export function ActionButton({
	children,
	click,
	label,
}: {
	children: ReactNode
	click: () => void
	label?: string
}) {
	return (
		<Button
			size="sm"
			variant="ghost"
			className="reportLink"
			aria-label={label}
			onClick={(e) => {
				e.stopPropagation()
				click()
			}}
		>
			{children}
		</Button>
	)
}
