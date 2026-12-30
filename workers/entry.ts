import { z } from 'zod'
declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database
      EVAL_CACHE: KVNamespace
      EXTRA_GENERATIONS: boolean
      EVALKIT_LIVE?: { modelId: string; apiKey: string }
    }
  }
}
const event = z.object({ id: z.string().min(1), text: z.string().min(1) })
// Local outbox seam. Duplicate delivery must not enqueue a second message.
export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/outbox')
      return new Response(null, { status: 404 })
    const { id, text } = event.parse(await request.json())
    const result = await env.DB.prepare('INSERT OR IGNORE INTO outbox(id,body) VALUES (?,?)')
      .bind(id, text)
      .run()
    return Response.json({ inserted: result.meta.changes === 1 })
  },
} satisfies ExportedHandler<Cloudflare.Env>
