import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { URL, fileURLToPath } from 'node:url'
import { evalReporter } from '@leitware/evalkit/reporter'

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: fileURLToPath(new URL('./entry.ts', import.meta.url).href),
      miniflare: {
        compatibilityDate: '2026-10-01',
        compatibilityFlags: ['nodejs_compat'],
        bindings: { EXTRA_GENERATIONS: process.env.EVALKIT_EXTRA_STEPS === '1' },
        d1Databases: ['DB'],
        kvNamespaces: ['EVAL_CACHE'],
        outboundService: () => new Response('External calls disabled', { status: 403 }),
      },
    }),
  ],
  test: {
    include: ['workers/*.worker.ts'],
    reporters: ['default', evalReporter({ fixturePricing: true })],
  },
})
