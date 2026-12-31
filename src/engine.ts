import { z } from 'zod'
import { validateScenarioText } from './authoring.js'
import { check, verdict } from './scenarios/grading.js'
import { execute } from './execution.js'
import type {
	Check,
	Conversation,
	Definition,
	Evaluation,
	Input,
	ResponseCache,
	Scenario,
	Suite,
	ToolName,
	Tools,
} from './contracts.js'
export { ProviderError, ToolFault } from './execution.js'

export function defineSuite<const T extends Tools, S>(
	suite: Suite<T, S>,
	disk?: (dir: string) => ResponseCache,
) {
	function scenario(spec: Scenario<T, S>): Evaluation {
		if (!/^[a-z0-9][a-z0-9._-]*$/i.test(spec.id) || !spec.expect.length)
			throw Error('Provide a stable scenario ID and at least one check')
		validateScenarioText(spec)
		if (!Number.isSafeInteger(spec.user.maxTurns) || spec.user.maxTurns < 1)
			throw Error('maxTurns must be a positive integer')
		const definition: Definition = {
			id: spec.id,
			name: spec.name,
			description: spec.description,
			tags: spec.tags ?? [],
			suite: suite.name,
			checks: spec.expect.map((c) => c.name),
			tools: Object.keys(suite.tools),
			mocks: Object.keys(spec.mocks ?? {}),
			goal: spec.user.goal,
		}
		return {
			...definition,
			run: async (options = {}) => {
				if (options.cacheDir && !options.cache) {
					if (!disk) throw Error('Use a cache binding instead of cacheDir inside a Worker')
					return execute({ suite, spec }, definition, { ...options, cache: disk(options.cacheDir) })
				}
				return execute({ suite, spec }, definition, options)
			},
		}
	}
	function called(name: ToolName<T>, times?: number): Check<S> {
		return check(times === undefined ? 'Calls ' + name : name + ' × ' + times, ({ spans }) => {
			const hits = spans.filter((s) => s.type === 'tool' && s.name === name)
			return verdict(
				times === undefined ? hits.length > 0 : hits.length === times,
				'Observed ' + hits.length + ' calls to ' + name,
				...hits.map((h) => h.id),
			)
		})
	}
	function calledWith<K extends ToolName<T>>(
		name: K,
		predicate: (args: Input<T, K>) => boolean,
		label = 'Matching ' + name + ' arguments',
	): Check<S> {
		return check(label, ({ spans }) => {
			const calls = spans.filter((s) => s.type === 'tool' && s.name === name)
			const tool = suite.tools[name]
			if (!tool) throw Error('Unknown tool ' + name)
			const matches = calls.filter((span) => {
				const input = z.safeParse<T[K]['input']>(tool.input, span.input)
				return input.success && predicate(input.data)
			})
			return verdict(
				matches.length > 0,
				matches.length + ' matching calls out of ' + calls.length,
				...(matches.length ? matches : calls).map((s) => s.id),
			)
		})
	}
	return {
		scenario,
		called,
		calledWith,
		check: (name: string, evaluate: Check<S>['evaluate']) => check<S>(name, evaluate),
	}
}

/** Run an app-owned conversation once and grade its observed turns with the usual checks. */
export function defineConversation<S>(source: Conversation<S>): Evaluation {
	validateScenarioText(source)
	if (!/^[a-z0-9][a-z0-9._-]*$/i.test(source.id) || !source.expect.length)
		throw Error('Provide a stable scenario ID and at least one check')
	const definition: Definition = {
		...(source.recordedAt ? { recordedAt: source.recordedAt } : {}),
		suite: source.suite,
		id: source.id,
		name: source.name,
		description: source.description,
		tags: source.tags ?? [],
		goal: source.goal,
		tools: [...new Set(source.tools ?? [])],
		mocks: [],
		checks: source.expect.map((c) => c.name),
	}
	return {
		...definition,
		run: (options = {}) => execute<{}, S>({ source, tools: {} }, definition, options),
	}
}
