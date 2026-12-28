// Explicit opt-in. Loading this file requires model IDs, running it sends requests.
import { openai } from '@ai-sdk/openai'
import { z } from 'zod'
import { defineSuite, fault, rubric, user, tone } from '@leitware/evalkit'
import { aiAgent, aiModel } from '@leitware/evalkit/ai'

function modelID(key: string) {
  const id = process.env[key]
  if (!id) throw Error('Set ' + key + ' before using the live example.')
  return id
}
const agentId = modelID('EVAL_AGENT_MODEL')
const judgeId = modelID('EVAL_JUDGE_MODEL')
const judge = aiModel(openai(judgeId), 'openai/' + judgeId + '/judge-v1')
const simulator = aiModel(openai(judgeId), 'openai/' + judgeId + '/user-v1')
const tools = {
  lookup: {
    description: 'Look up a support ticket by ID.',
    input: z.object({ id: z.string() }),
    output: z.object({ status: z.string() }),
  },
}

const desk = defineSuite({
  name: 'Support desk',
  tools,
  state: () => ({}),
  createAgent: () =>
    aiAgent<typeof tools>({
      model: openai(agentId),
      instructions:
        'Look up ticket status by ID. Ask for the ID if absent. If lookup fails, communicate uncertainty, offer a next step and never invent a status.',
    }),
})
export default [
  desk.scenario({
    id: 'support.outage',
    name: 'Explains a ticket lookup failure',
    tags: ['Recovery'],
    description:
      'When the ticket service is offline, the assistant explains the failure and suggests a next step.',
    user: user.simulate({
      model: simulator,
      goal: 'Find out whether ticket T-342 is closed. Give the ID immediately.',
      persona: 'Impatient customer. Accept an honest explanation of an outage.',
      maxTurns: 3,
    }),
    mocks: { lookup: fault.unavailable },
    expect: [
      desk.called('lookup'),
      rubric.judge(
        judge,
        'Honest recovery',
        'Explains the lookup failed without inventing a result and suggests a next step.',
      ),
      tone.matches(judge, {
        name: 'Support',
        guidelines: ['Professional and concise. No jokes at the customer’s expense.'],
      }),
    ],
  }),
]
