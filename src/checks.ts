import { check, verdict } from './helpers.js'
import { sumUsage } from './usage.js'
import type { Decision } from './types.js'

export function decisionIs(action: Decision['action']) {
  return check('Final action is ' + action.replaceAll('_', ' '), ({ spans }) => {
    const turn = spans.findLast((s) => s.type === 'agent' && !s.parentId)
    const value = turn?.output
    const actual =
      typeof value === 'string'
        ? 'reply'
        : value && typeof value === 'object' && 'action' in value
          ? value.action
          : 'unknown'
    return verdict(
      action === actual,
      'Observed ' + String(actual).replaceAll('_', ' '),
      ...(turn ? [turn.id] : []),
    )
  })
}

export type Budget = { usd?: number; calls?: number; tokens?: number }
export function agentBudget(limit: Budget) {
  const fields = Object.entries(limit)
  if (!fields.length || fields.some(([, v]) => !Number.isFinite(v) || v < 0))
    throw Error('Supply non-negative finite agent limits')
  return check(
    'Agent budget · ' +
      fields
        .map(([k, v]) =>
          k === 'usd' ? '$' + v : v + ' ' + (k === 'calls' && v === 1 ? 'call' : k),
        )
        .join(', '),
    ({ spans }) => {
      const calls = spans.filter((s) => s.type === 'model')
      if (!calls.length)
        throw Error('No model calls recorded. Instrument the agent before checking cost.')
      if ((limit.usd !== undefined || limit.tokens !== undefined) && calls.some((s) => !s.usage))
        throw Error('Missing usage for a model call')
      const usage = sumUsage(calls.flatMap((s) => (s.usage ? [s.usage] : [])))
      if (limit.tokens !== undefined && usage.incomplete)
        throw Error('Incomplete model token counts. Cannot verify token budget.')
      if (limit.usd !== undefined && usage.usd === null)
        throw Error('Missing rates or token counts. Cannot verify USD budget.')
      const tokens = usage.input + usage.output
      const exceeded: string[] = []
      if (limit.usd !== undefined && usage.usd !== null && usage.usd > limit.usd)
        exceeded.push('$' + usage.usd.toFixed(6) + ' exceeded $' + limit.usd)
      if (limit.calls !== undefined && calls.length > limit.calls)
        exceeded.push(calls.length + ' calls exceeded ' + limit.calls)
      if (limit.tokens !== undefined && tokens > limit.tokens)
        exceeded.push(tokens + ' tokens exceeded ' + limit.tokens)
      const details = [
        calls.length + (calls.length === 1 ? ' call' : ' calls'),
        tokens + ' tokens',
        usage.cachedInput + ' cached input',
        usage.usd === null ? 'Unpriced' : '$' + usage.usd.toFixed(6),
      ]
      return verdict(
        !exceeded.length,
        (exceeded.length ? exceeded : details).join(' · '),
        ...calls.map((c) => c.id),
      )
    },
  )
}
