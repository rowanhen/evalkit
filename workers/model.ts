import { createGateway } from 'ai'
import type { LiveProvider } from '@leitware/evalkit/ai'

// Swap this adapter for a direct AI SDK provider without changing your scenarios.
export const provider: LiveProvider = {
  origin: 'https://ai-gateway.vercel.sh',
  apiKeyEnv: 'AI_GATEWAY_API_KEY',
  createModel: (modelId, apiKey) => createGateway({ apiKey })(modelId),
}
