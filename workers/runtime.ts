import { env } from 'cloudflare:workers'
import { redactKey, type LiveModelFactory } from '@leitware/evalkit/ai'
import { provider } from './model.js'

// Use the same helper in any *.worker.ts suite. The factory runs once per agent session.
const settings = env.EVALKIT_LIVE
export const live = !!settings
export const evalOptions = settings ? { redact: redactKey(settings.apiKey) } : {}
export function modelFor(offline: LiveModelFactory) {
  return settings ? provider.createModel(settings.modelId, settings.apiKey) : offline()
}
