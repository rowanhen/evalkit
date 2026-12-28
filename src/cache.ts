import { z } from 'zod'
import type { ResponseCache, StructuredModel, Usage } from './types.js'

export async function request<T>(
  cache: ResponseCache | undefined,
  role: string,
  model: StructuredModel,
  prompt: string,
  schema: z.ZodType<T>,
  signal: AbortSignal,
): Promise<{ value: T; usage: Usage }> {
  let key = ''
  if (cache) {
    const encoded = new TextEncoder().encode(
      JSON.stringify([1, role, model.key, prompt, z.toJSONSchema(schema)]),
    )
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoded))
    key = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
    const saved = await cache.get(key)
    if (saved !== null) {
      try {
        const value = schema.parse(JSON.parse(saved))
        return { value, usage: { input: 0, output: 0, cachedInput: 0, usd: 0, hits: 1 } }
      } catch (e) {
        if (!(e instanceof SyntaxError || e instanceof z.ZodError)) throw e
      }
    }
  }
  signal.throwIfAborted()
  const response = await model.generate(prompt, schema, signal)
  const value = schema.parse(response.value)
  signal.throwIfAborted()
  if (cache) await cache.put(key, JSON.stringify(value))
  return { value, usage: response.usage }
}
