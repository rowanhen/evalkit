import { defineSuite } from './engine.js'
import type { Context, Decision, Scenario, Tools } from './types.js'

export interface AgentHistory<S> {
  turns: { session: string; evicted: boolean; before: S; after: S }[]
}

/** Evaluate named Cloudflare Agents without putting RPC stubs or bindings in the report. */
export function defineAgentSuite<A extends object, S, const T extends Tools>(config: {
  name: string
  tools: T
  /** Resolve a local instance by name, e.g. getAgentByName(env.MEMORY, name). */
  getAgent: (name: string) => Promise<A>
  /** Return only the serializable state your checks need. */
  snapshot: (agent: A) => Promise<S>
  /** Supply evictDurableObject to force a cold start before each returning session. */
  evictBetweenTurns?: (agent: A) => Promise<void>
  send: (turn: {
    agent: A
    message: string
    session: string
    ctx: Context<T>
  }) => Promise<string | Decision>
}) {
  function build(sessions?: readonly string[], trigger?: string) {
    return defineSuite<T, AgentHistory<S>>({
      name: config.name,
      tools: config.tools,
      ...(sessions ? { sessions } : {}),
      state: () => ({ turns: [] }),
      createAgent(state) {
        const agents = new Map<string, { name: string; agent: A }>()
        const evict = config.evictBetweenTurns
        return async (ctx, messages) => {
          const session = sessions?.[state.turns.length] ?? 'default'
          const previous = agents.get(session)
          const name = previous?.name ?? 'evalkit-' + crypto.randomUUID()
          if (previous && evict) {
            await ctx.child('Evict Durable Object', { session }, async () => {
              await evict(previous.agent)
              return { evicted: true }
            })
          }
          ctx.signal.throwIfAborted()
          const agent = previous && !evict ? previous.agent : await config.getAgent(name)
          agents.set(session, { name, agent })
          const before = structuredClone(await config.snapshot(agent))
          ctx.signal.throwIfAborted()
          const reply = await config.send({
            agent,
            message: trigger ?? messages.at(-1)?.content ?? '',
            session,
            ctx,
          })
          const after = structuredClone(await config.snapshot(agent))
          state.turns.push({ session, evicted: !!previous && !!evict, before, after })
          return reply
        }
      },
    })
  }
  return {
    ...build(),
    scenario({
      sessions,
      ...spec
    }: Scenario<T, AgentHistory<S>> & {
      /** Logical session per turn. Repeated labels address the same Durable Object. */
      sessions?: readonly string[]
    }) {
      if (sessions && (sessions.length !== spec.user.maxTurns || sessions.some((s) => !s.trim())))
        throw Error('Provide one non-empty session name per possible turn')
      return build(sessions?.slice(), spec.user.trigger).scenario(spec)
    },
  }
}
