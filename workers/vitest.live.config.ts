import { liveSettings } from '@leitware/evalkit/ai'
import { provider } from './model.js'
import { workerConfig } from './vitest.config.js'

const { origin } = provider
const url = new URL(origin)
if (
  url.origin !== origin ||
  !(
    url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  )
)
  throw Error('Use an HTTPS provider origin or a local HTTP origin in model.ts.')
const settings = liveSettings(provider, process.env)
console.log('Live evals · ' + settings.modelId + ' · ' + origin + ' · provider charges may apply')
export default workerConfig({ origin, ...settings })
