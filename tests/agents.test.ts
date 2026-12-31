import { expect, it } from 'vitest'
import { defineAgentSuite, user } from '@leitware/evalkit/cloudflare'

const spec = {
  id: 'memory.count',
  name: 'Recalls a saved count',
  description: 'When a user returns, the agent increments their own count.',
  user: user.script('Count', 'Count', 'Count'),
  sessions: ['One', 'Two', 'One'],
} as const

function makeSuite(evict?: (agent: { name: string }) => Promise<void>) {
  const storage = new Map<string, { count: number }>()
  const names: string[] = []
  const suite = defineAgentSuite({
    name: 'Counter',
    tools: {},
    async getAgent(name) {
      names.push(name)
      const state = storage.get(name) ?? { count: 0 }
      storage.set(name, state)
      return { name, state, binding: 'private', nonSerializable: () => null }
    },
    ...(evict ? { evictBetweenTurns: evict } : {}),
    snapshot: async (agent) => agent.state,
    send: async ({ agent, message }) => message + ' ' + ++agent.state.count,
  })
  const scenario = suite.scenario({
    ...spec,
    expect: [
      suite.check(
        'Independent counters',
        ({ state }) => state.turns.map((t) => t.after.count).join() === '1,1,2',
      ),
    ],
  })
  return { names, storage, suite, scenario }
}

it('isolates concurrent runs, reuses active sessions and captures independent snapshots', async () => {
  const { names, scenario } = makeSuite()
  const runs = await Promise.all([scenario.run(), scenario.run()])
  expect(new Set(names).size).toBe(4)
  expect(names).toHaveLength(4)
  for (const r of runs) {
    expect(r.status).toBe('passed')
    expect(r.messages.filter((m) => m.role === 'assistant').map((m) => m.session)).toEqual(
      spec.sessions,
    )
    expect(r.state.after).toMatchObject({
      turns: [
        { before: { count: 0 }, after: { count: 1 }, session: 'One', evicted: false },
        { before: { count: 0 }, after: { count: 1 }, session: 'Two', evicted: false },
        { before: { count: 1 }, after: { count: 2 }, session: 'One', evicted: false },
      ],
    })
    expect(JSON.stringify(r)).not.toContain('private')
  }
})
it('detects state lost across eviction and reopens the original name', async () => {
  const { scenario, storage, names } = makeSuite(async ({ name }) => {
    storage.delete(name)
  })
  const r = await scenario.run()
  expect(r.status).toBe('failed')
  expect(names[2]).toBe(names[0])
  expect(r.spans.find((s) => s.name === 'Evict Durable Object')).toMatchObject({
    status: 'ok',
    input: { session: 'One' },
  })
})
it('surfaces an eviction error and stops before the next RPC', async () => {
  const { scenario, names } = makeSuite(async () => {
    throw Error('Eviction failed')
  })
  const r = await scenario.run()
  expect(r.status).toBe('error')
  expect(r.failures[0]?.message).toBe('Eviction failed')
  expect(names).toHaveLength(2)
})
it('rejects ambiguous session lists before resolving any bindings', () => {
  const { suite, names } = makeSuite()
  for (const sessions of [['One'], ['One', ' ', 'Two']])
    expect(() =>
      suite.scenario({ ...spec, sessions, expect: [suite.check('ok', () => true)] }),
    ).toThrow(/session name/)
  expect(names).toHaveLength(0)
})
it('passes a scheduled trigger without inventing a user message', async () => {
  const { suite } = makeSuite()
  const r = await suite
    .scenario({
      ...spec,
      user: user.scheduled('Alarm'),
      sessions: ['One'],
      expect: [suite.check('ok', () => true)],
    })
    .run()
  expect(r.messages).toEqual([{ role: 'assistant', content: 'Alarm 1', session: 'One', id: 'm1' }])
})
