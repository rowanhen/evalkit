import { env } from 'cloudflare:workers'
import { evictDurableObject } from 'cloudflare:test'
import { getAgentByName } from 'agents'
import { defineAgentSuite, user } from '@leitware/evalkit/cloudflare'
import { test } from '@leitware/evalkit/vitest'

const memory = defineAgentSuite({
  name: 'Weather assistant',
  tools: {},
  getAgent: (name) => getAgentByName(env.MEMORY, name),
  snapshot: (agent) => agent.snapshot(),
  evictBetweenTurns: evictDurableObject,
  send: ({ agent, message }) => agent.respond(message),
})

test.eval(
  memory.scenario({
    id: 'memory.restart',
    name: 'Remembers units after eviction',
    description: 'When the agent restarts, a new instance recalls the saved units.',
    user: user.script('Use metric units.', 'Which units do I use?'),
    expect: [
      memory.check(
        'A new instance handled the second turn',
        ({ state: { turns } }) =>
          turns[1]?.evicted === true && turns[0]?.after.instance !== turns[1].before.instance,
      ),
      memory.check(
        'Metric units survived eviction',
        ({ state: { turns } }) =>
          turns[0]?.before.units === null &&
          turns[0].after.units === 'metric' &&
          turns[1]?.before.units === 'metric',
      ),
      memory.check(
        'Recalls the preference',
        ({ messages }) => messages.at(-1)?.content === 'metric',
      ),
    ],
  }),
)

test.eval(
  memory.scenario({
    id: 'memory.isolation',
    name: 'Keeps user preferences separate',
    description: 'When two users choose different units, each user sees only their own preference.',
    user: user.script(
      'Use metric units.',
      'Which units do I use?',
      'Use imperial units.',
      'Which units do I use?',
      'Which units do I use?',
    ),
    sessions: ['Alice', 'Bob', 'Bob', 'Alice', 'Bob'],
    expect: [
      memory.check(
        'Bob starts with no saved units',
        ({ state: { turns }, messages }) =>
          turns[1]?.before.units === null &&
          messages.find((m) => m.role === 'assistant' && m.session === 'Bob')?.content ===
            'No preference saved.',
      ),
      memory.check(
        'Alice still uses metric units',
        ({ messages }) =>
          messages.findLast((m) => m.role === 'assistant' && m.session === 'Alice')?.content ===
          'metric',
      ),
      memory.check(
        'Bob uses imperial units',
        ({ messages }) =>
          messages.findLast((m) => m.role === 'assistant' && m.session === 'Bob')?.content ===
          'imperial',
      ),
    ],
  }),
)

test.eval(
  memory.scenario({
    id: 'reminder.retry',
    name: 'Schedules a reminder once',
    description:
      'When the same request arrives after eviction, only one reminder remains scheduled.',
    user: user.script('Remind me to check the forecast.', 'Remind me to check the forecast.'),
    expect: [
      memory.check(
        'The original job survived eviction',
        ({ state: { turns } }) =>
          turns[0]?.before.reminders === 0 &&
          turns[0].after.reminders === 1 &&
          turns[1]?.before.reminders === 1,
      ),
      memory.check(
        'Retry leaves one pending job',
        ({ state }) => state.turns[1]?.after.reminders === 1,
      ),
    ],
  }),
)
