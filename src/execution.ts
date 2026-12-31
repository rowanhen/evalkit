import { z } from 'zod'
import { request } from './cache.js'
import { sumUsage } from './usage.js'
import { verdict } from './scenarios/grading.js'
import { inboxDecision } from './scenarios/inbox-decision.js'
import type {
	Ask,
	Context,
	Conversation,
	Definition,
	Failure,
	Fault,
	Input,
	Kind,
	Options,
	Output,
	Result,
	Scenario,
	Span,
	Suite,
	ToolName,
	Tools,
} from './contracts.js'

const elapsed = (start: number) => Math.round((performance.now() - start) * 100) / 100
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
function isFault(x: unknown): x is Fault {
	return (
		!!x &&
		typeof x === 'object' &&
		'fault' in x &&
		x.fault === true &&
		'code' in x &&
		'message' in x
	)
}
export class ToolFault extends Error {
	constructor(readonly detail: Fault) {
		super(detail.code + ': ' + detail.message)
	}
}
export class ProviderError extends Error {}

export async function execute<T extends Tools, S>(
	mode: { suite: Suite<T, S>; spec: Scenario<T, S> } | { source: Conversation<S>; tools: T },
	definition: Definition,
	options: Options,
): Promise<Result> {
	const tools = 'suite' in mode ? mode.suite.tools : mode.tools
	const start = performance.now()
	const control = new AbortController()
	const signal = control.signal
	const result: Result = {
		...definition,
		schemaVersion: 1,
		iteration: options.iteration ?? 1,
		status: 'passed',
		messages: [],
		spans: [],
		grades: [],
		failures: [],
		state: { before: null, after: null },
		usage: sumUsage([]),
		durationMs: 0,
	}
	const { spans, messages, failures, grades } = result
	let session: { state: S } | undefined
	function currentState() {
		if (!session) throw Error('Session has not started')
		return session.state
	}
	let phase: Kind = 'configuration'
	function fail(kind: Kind, code: string, message: string, ...evidence: string[]) {
		const f: Failure = { kind, code, message, evidence }
		failures.push(f)
		return f
	}
	function trace(parent?: Span): Context<T> {
		const ctx: Context<T> = {
			signal,
			tools,
			start(type, name, input) {
				signal.throwIfAborted()
				const span: Span = {
					type,
					name,
					input: structuredClone(input),
					id: 's' + (spans.length + 1),
					startMs: elapsed(start),
					durationMs: 0,
					status: 'running',
					...(parent ? { parentId: parent.id } : {}),
				}
				spans.push(span)
				return span
			},
			end(span, output, status = 'ok', usage) {
				span.output = structuredClone(output)
				span.durationMs = Math.max(0, elapsed(start) - span.startMs)
				span.status = status
				if (usage) span.usage = usage
			},
			async child(name, input, operation) {
				const span = ctx.start('agent', name, input)
				try {
					const value = await operation(trace(span))
					ctx.end(span, value)
					return value
				} catch (e) {
					ctx.end(span, errorText(e), 'error')
					throw e
				}
			},
			async invoke<K extends ToolName<T>>(name: K, input: Input<T, K>) {
				const span = ctx.start('tool', name, input)
				const schema = tools[name]
				const stub = 'spec' in mode ? mode.spec.mocks?.[name] : undefined
				let kind: Kind = 'schema',
					code = 'INVALID_INPUT'
				try {
					if (!schema) throw Error('Unknown tool ' + name)
					const validated: Input<T, K> = z.parse<T[K]['input']>(schema.input, input)
					kind = 'mock'
					code = 'MISSING_MOCK'
					if (!stub) throw Error('No stub for ' + name + '. Live calls are disabled.')
					code = 'MOCK_THROW'
					const call = spans.filter((s) => s.type === 'tool' && s.name === name).length
					const value = await stub(validated, currentState(), trace(span), call)
					if (isFault(value)) {
						ctx.end(span, value, 'fault')
						throw new ToolFault(value)
					}
					code = 'INVALID_MOCK_OUTPUT'
					const parsed: Output<T, K> = z.parse<T[K]['output']>(schema.output, value)
					ctx.end(span, parsed)
					return parsed
				} catch (e) {
					if (!(e instanceof ToolFault)) {
						ctx.end(span, errorText(e), 'error')
						fail(kind, code, name + ': ' + errorText(e), span.id)
					}
					throw e
				}
			},
		}
		return ctx
	}
	const root = trace()
	const ask: Ask = async (role, model, prompt, schema) => {
		const span = root.start(role, model.key, prompt)
		try {
			const { value, usage } = await request(options.cache, role, model, prompt, schema, signal)
			root.end(span, value, 'ok', usage)
			return value
		} catch (e) {
			root.end(span, errorText(e), 'error')
			throw e
		}
	}
	async function simulate(suite: Suite<T, S>, spec: Scenario<T, S>) {
		const state = suite.state()
		session = { state }
		result.state.before = structuredClone(state)
		const agent = await suite.createAgent(state, signal)
		for (let i = 0; i < spec.user.maxTurns; i++) {
			phase = 'simulator'
			const content = await spec.user.next(structuredClone(messages), ask)
			if (content === null) break
			if (!content.trim()) throw Error('Empty user message')
			const sessionName = suite.sessions?.[i]
			const label = sessionName ? { session: sessionName } : {}
			if (!spec.user.trigger)
				messages.push({ role: 'user', content, id: 'm' + (messages.length + 1), ...label })
			phase = 'agent'
			const answer = await root.child(suite.name, content, async (ctx) => {
				const response = await agent(ctx, structuredClone(messages))
				return typeof response === 'string' ? response : inboxDecision(response)
			})
			if (typeof answer !== 'string' && answer.action !== 'reply') break
			messages.push({
				role: 'assistant',
				content: typeof answer === 'string' ? answer : answer.reply,
				...label,
				id: 'm' + (messages.length + 1),
			})
			if (failures.length) return
		}
		if (failures.length) return
		if (!messages.length && !spec.user.trigger) {
			fail('simulator', 'NO_MESSAGES', 'Simulator ended before first message')
			return
		}
	}
	async function observe(source: Conversation<S>) {
		phase = 'agent'
		const captured = await source.run(signal)
		signal.throwIfAborted()
		if (!captured.turns.length) throw Error('No observed turns')
		session = { state: captured.state }
		const observedTools = new Set(definition.tools)
		for (const turn of captured.turns) {
			if (!turn.user.trim()) throw Error('Empty observed user message')
			messages.push({ role: 'user', content: turn.user, id: 'm' + (messages.length + 1) })
			const agent = root.start('agent', source.suite, turn.user)
			agent.observed = true
			const ctx = trace(agent)
			for (const step of turn.events ?? []) {
				if (step.type === 'tool') observedTools.add(step.name)
				const child = ctx.start(step.type, step.name, step.input ?? null)
				child.observed = true
				ctx.end(child, step.output ?? null, step.status ?? 'ok', step.usage)
				child.startMs = child.durationMs = 0
			}
			const decision = inboxDecision(turn.decision)
			root.end(agent, decision)
			agent.startMs = agent.durationMs = 0
			if (decision.action === 'reply')
				messages.push({
					role: 'assistant',
					content: decision.reply,
					id: 'm' + (messages.length + 1),
				})
		}
		result.tools = [...observedTools]
	}
	async function run() {
		if ('source' in mode) await observe(mode.source)
		else await simulate(mode.suite, mode.spec)
		if (failures.length) return
		phase = 'grader'
		for (const grader of ('source' in mode ? mode.source : mode.spec).expect) {
			signal.throwIfAborted()
			try {
				const value = await grader.evaluate({
					goal: definition.goal,
					state: structuredClone(currentState()),
					messages: structuredClone(messages),
					spans: structuredClone(spans.filter((s) => s.type !== 'judge')),
					ask,
				})
				const v =
					typeof value === 'boolean'
						? verdict(value, value ? 'Condition met' : 'Condition failed')
						: value
				grades.push({ ...v, name: grader.name })
				if (!v.pass)
					fail('assertion', 'CHECK_FAILED', grader.name + ' — ' + v.reason, ...v.evidence)
			} catch (e) {
				fail('grader', 'GRADER_ERROR', grader.name + ': ' + errorText(e))
			}
		}
	}
	const ms = options.timeoutMs ?? 60000
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		await Promise.race([
			run(),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => {
					const e = Error('Exceeded ' + ms + ' ms')
					control.abort(e)
					reject(e)
				}, ms)
			}),
		])
	} catch (e) {
		if (signal.aborted) fail('timeout', 'TIMEOUT', errorText(e))
		else if (!failures.length)
			fail(
				e instanceof ProviderError ? 'provider' : phase,
				'EXECUTION_ERROR',
				errorText(e),
				...spans.filter((s) => s.status === 'error').map((s) => s.id),
			)
	} finally {
		clearTimeout(timer)
		result.state.after = session?.state ?? null
		for (const span of spans)
			if (span.status === 'running')
				root.end(span, signal.aborted ? 'Timed out' : 'Unfinished span', 'error')
		result.usage = sumUsage(spans.flatMap((s) => (s.usage ? [s.usage] : [])))
		if (
			('source' in mode && !spans.some((s) => s.type === 'model')) ||
			spans.some(
				(s) => (s.type === 'model' || s.type === 'simulator' || s.type === 'judge') && !s.usage,
			)
		) {
			result.usage.incomplete = true
			result.usage.usd = null
		}
		result.durationMs = elapsed(start)
	}
	if (failures.some((f) => f.kind !== 'assertion' && f.kind !== 'grader')) result.status = 'error'
	else if (failures.some((f) => f.kind === 'assertion')) result.status = 'failed'
	else if (failures.length) result.status = 'inconclusive'
	return JSON.parse(JSON.stringify(result, options.redact))
}
