import type { Usage } from './types.js'
export function sumUsage(items: readonly Usage[]): Usage {
  return items.reduce<Usage>(
    (a, b) => ({
      ...(a.incomplete || b.incomplete ? { incomplete: true as const } : {}),
      input: a.input + b.input,
      cachedInput: a.cachedInput + b.cachedInput,
      output: a.output + b.output,
      hits: a.hits + b.hits,
      usd: a.usd === null || b.usd === null ? null : a.usd + b.usd,
    }),
    { input: 0, output: 0, cachedInput: 0, hits: 0, usd: 0 },
  )
}
