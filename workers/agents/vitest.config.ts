import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { URL, fileURLToPath } from 'node:url'
import { evalReporter } from '@leitware/evalkit/reporter'

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: fileURLToPath(new URL('./entry.ts', import.meta.url)),
      miniflare: {
        compatibilityDate: '2026-10-01',
        compatibilityFlags: ['nodejs_compat'],
        durableObjects: { MEMORY: { className: 'MemoryAgent', useSQLite: true } },
        outboundService: () => new Response('External calls disabled', { status: 403 }),
      },
    }),
  ],
  test: {
    include: ['workers/agents/*.worker.ts'],
    reporters: ['default', evalReporter()],
  },
})
