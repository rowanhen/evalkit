import { describe, expect, it } from 'vitest'
import {
	defineConversation,
	check,
	decisionIs,
	verdict,
	agentBudget,
	type ObservedTurn,
} from '@leitware/evalkit/cloudflare'
const text = {
	id: 'club.staff',
	name: 'Hands off after clarification',
	description: 'When the venue is known, the agent checks availability and leaves a private note.',
	suite: 'Club support',
	goal: 'Verify court availability',
} as const
const turns: ObservedTurn[] = [
	{ user: 'Is a court free?', decision: { action: 'reply', reply: 'Which club?' } },
	{
		user: 'Hull',
		decision: { action: 'handoff', reply: '', reason: 'Verify outage' },
		events: [{ type: 'tool', name: 'courtAvailability', status: 'fault' }],
	},
]

describe('Recorded conversations', () => {
	it('when a session ends, grades it once and keeps tool evidence', async () => {
		let executions = 0
		const scenario = defineConversation<{ reads: number }>({
			...text,
			async run() {
				executions++
				return { turns, state: { reads: 1 } }
			},
			expect: [
				decisionIs('handoff'),
				check('One read', ({ state, spans }) =>
					verdict(state.reads === 1, 'Review access', ...spans.slice(-1).map((span) => span.id)),
				),
			],
		})
		const r = await scenario.run()
		expect(executions).toBe(1)
		expect(r.status).toBe('passed')
		expect(r.messages.map((m) => m.content)).toEqual(['Is a court free?', 'Which club?', 'Hull'])
		expect(r.tools).toEqual(['courtAvailability'])
		expect(r.spans.at(-1)).toMatchObject({ parentId: 's2', status: 'fault', observed: true })
		expect(r.grades.at(-1)?.evidence).toEqual(['s3'])
		expect(r.usage.usd).toBeNull()
	})
	it('when a session has no turns, rejects it before grading', async () => {
		const r = await defineConversation({
			...text,
			run: async () => ({ turns: [], state: {} }),
			expect: [check('Satisfied', () => true)],
		}).run()
		expect(r.status).toBe('error')
		expect(r.grades).toHaveLength(0)
	})
	it('when cost data is missing, refuses to infer the budget result', async () => {
		const measured: ObservedTurn = {
			user: 'Can someone help?',
			decision: { action: 'handoff', reply: '' },
			events: [
				{
					type: 'model',
					name: 'fixture',
					usage: { input: 50, cachedInput: 0, output: 10, hits: 0, usd: 0.01 },
				},
			],
		}
		const evaluate = (observed: ObservedTurn[]) =>
			defineConversation({
				...text,
				run: async () => ({ turns: observed, state: {} }),
				expect: [agentBudget({ usd: 0.001 })],
			}).run()
		expect((await evaluate([measured])).status).toBe('failed')
		expect((await evaluate(turns)).status).toBe('inconclusive')
	})
})
