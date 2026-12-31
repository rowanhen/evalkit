import { defineSuite } from './engine.js'
import type { Agent, Decision, Tools, ResponseCache } from './contracts.js'
export * from './contracts.js'
export * from './checks.js'
export * from './scenarios/inbox-decision.js'
export * from './scenarios/scenario-user.js'
export * from './scenarios/mock-tools.js'
export * from './scenarios/grading.js'
export * from './scenarios/matrix.js'
export * from './usage.js'
export { defineSuite, defineConversation, ProviderError, ToolFault } from './engine.js'
export { validateScenarioText } from './authoring.js'

/** Resolve bindings in the running test, never in the serializable state or the report. */
export function defineWorkerSuite<const T extends Tools, S, Env extends object>(suite: {
	name: string
	tools: T
	state: () => S
	bindings: () => Env
	createAgent: (scope: {
		env: Env
		state: S
		signal: AbortSignal
	}) => Agent<T, string | Decision> | Promise<Agent<T, string | Decision>>
}) {
	return defineSuite<T, S>({
		name: suite.name,
		tools: suite.tools,
		state: suite.state,
		createAgent: (state, signal) => suite.createAgent({ env: suite.bindings(), state, signal }),
	})
}

/** Supply a local Miniflare KV namespace. Use a different namespace per test environment. */
export function kvCache(binding: ResponseCache, prefix = 'evalkit:v1:'): ResponseCache {
	return {
		get: (key) => binding.get(prefix + key),
		put: (key, value) => binding.put(prefix + key, value),
	}
}

export { defineAgentSuite, type AgentHistory } from './agents.js'
