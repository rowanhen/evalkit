// These must fail compilation if the API loses type safety.
import { defineSuite, user, type Stubs } from '@leitware/evalkit'
import { z } from 'zod'
const tools = {
  search: {
    description: 'Search',
    input: z.object({ q: z.string() }),
    output: z.object({ hits: z.number() }),
  },
}
const s = defineSuite({
  name: 'Type test',
  tools,
  state: () => ({ calls: 0 }),
  createAgent: () => async (ctx) => {
    // @ts-expect-error wrong input
    await ctx.invoke('search', { q: 42 })
    const out = await ctx.invoke('search', { q: 'a' })
    // @ts-expect-error no such property
    return out.string
  },
})
// @ts-expect-error unknown tool
s.called('something')
const mocks: Stubs<typeof tools, { calls: number }> = {
  // @ts-expect-error invalid response type
  search: () => ({ hits: 'one' }),
}
s.scenario({
  id: 'test',
  name: 'Checks the search type',
  description: 'When the input type changes, the compiler rejects incompatible stubs.',
  user: user.script('Hello'),
  mocks,
  expect: [
    // @ts-expect-error state contains calls only
    s.check('state', ({ state }) => state.unknown === 0),
  ],
})

s.scenario({
  id: 'test',
  // @ts-expect-error identifier used instead of a title
  name: 'calendar.book1',
  // @ts-expect-error lacks a condition and an expected outcome
  description: 'Search test',
  user: user.script('Hello'),
  expect: [s.called('search')],
})

import { defineWorkerSuite, type Decision } from '@leitware/evalkit/cloudflare'
import { aiTool } from '@leitware/evalkit/ai'
defineWorkerSuite({
  name: 'Bindings',
  tools,
  bindings: () => ({ DB: { read: () => 1 } }),
  state: () => ({ count: 0 }),
  createAgent:
    ({ env, state }) =>
    async (ctx) => {
      state.count = env.DB.read()
      // @ts-expect-error no unrelated binding
      env.SECRET
      // @ts-expect-error only declared names are available
      aiTool(ctx, 'delete')
      const lookup = aiTool(ctx, 'search')
      // @ts-expect-error wrong input for the single-tool adapter
      await lookup.execute({ q: 3 })
      const answer = await lookup.execute({ q: 'typed' })
      return String(answer.hits)
    },
})
// @ts-expect-error a private action must have no public reply
const leaked: Decision = { action: 'handoff', reply: 'Private reason' }
void leaked
