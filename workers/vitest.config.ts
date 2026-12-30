import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { URL, fileURLToPath } from 'node:url'
import { evalReporter } from '@leitware/evalkit/reporter'

type Live = { origin: string; modelId: string; apiKey: string }

export function workerConfig(live?: Live) {
  return defineConfig({
    plugins: [
      cloudflareTest({
        main: fileURLToPath(new URL('./entry.ts', import.meta.url).href),
        miniflare: {
          compatibilityDate: '2026-10-01',
          compatibilityFlags: ['nodejs_compat'],
          bindings: {
            EXTRA_GENERATIONS: !live && process.env.EVALKIT_EXTRA_STEPS === '1',
            ...(live ? { EVALKIT_LIVE: { modelId: live.modelId, apiKey: live.apiKey } } : {}),
          },
          d1Databases: ['DB'],
          kvNamespaces: ['EVAL_CACHE'],
          async outboundService(request) {
            if (!live || request.method !== 'POST' || new URL(request.url).origin !== live.origin)
              return new Response('External calls disabled', { status: 403 })
            const headers = Object.fromEntries(request.headers)
            // Let the host's fetch compute framing for its own copy of the body.
            for (const name of [
              'content-length',
              'transfer-encoding',
              'connection',
              'host',
              'cf-worker',
            ])
              delete headers[name]
            const response = await fetch(request.url, {
              method: 'POST',
              headers,
              body: await request.arrayBuffer(),
              redirect: 'manual',
              signal: AbortSignal.timeout(55000),
            })
            // Never forward credentials through redirects or log raw provider errors.
            if (!response.ok) {
              await response.body?.cancel()
              const status = response.status < 400 ? 502 : response.status
              return Response.json(
                { error: { message: 'Model request failed (HTTP ' + response.status + ')' } },
                { status },
              )
            }
            return new Response(await response.arrayBuffer(), {
              headers: {
                'content-type': response.headers.get('content-type') ?? 'application/json',
              },
            })
          },
        },
      }),
    ],
    test: {
      include: ['workers/*.worker.ts'],
      reporters: ['default', evalReporter({ fixturePricing: !live })],
    },
  })
}

export default workerConfig()
