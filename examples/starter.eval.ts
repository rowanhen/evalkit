import { defineSuite, user } from '@leitware/evalkit'

const suite = defineSuite({
	name: 'Starter',
	tools: {},
	state: () => ({}),
	createAgent: () => async (_ctx, messages) => 'Echo: ' + messages.at(-1)?.content,
})

export default [
	suite.scenario({
		id: 'echo',
		name: 'Echoes a greeting',
		description: 'When the user says hello, the assistant repeats the greeting.',
		user: user.script('Hello'),
		expect: [
			suite.check('Echoes input', ({ messages }) => messages.at(-1)?.content === 'Echo: Hello'),
		],
	}),
]
