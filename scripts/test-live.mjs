// Exercise the actual SDK transport and the Worker runtime without a cloud account.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const exec = promisify(execFile)
const dir = resolve(process.argv[2] ?? '.evalkit')
mkdirSync(dir, { recursive: true })
const cwd = mkdtempSync(join(dir, 'test-live-'))
const cli = resolve(
  process.argv[2] ? join(dir, 'node_modules/@leitware/evalkit/dist/cli.js') : 'dist/cli.js',
)
const demo = 'evalkit-workers/demo.mjs'
const key = 'synthetic-test-secret-do-not-log'
const model = 'local/test-model'
const env = { ...process.env, PWD: cwd, EVAL_AGENT_MODEL: model, AI_GATEWAY_API_KEY: key }
const requests = []
let mode = 'pass'

const server = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const request = JSON.parse(body)
  requests.push({ path: req.url, headers: req.headers, request })
  res.setHeader('content-type', 'application/json')
  if (mode === 'error') {
    res.writeHead(401)
    res.end(JSON.stringify({ error: { message: 'Invalid credentials ' + key } }))
    return
  }
  const prompt = JSON.stringify(request.prompt)
  if (req.url === '/v1/chat/completions') {
    if (request.stream) {
      res.setHeader('content-type', 'text/event-stream')
      for (const content of ['Good', ' morning', null]) {
        const chunk = {
          id: 'chatcmpl-local',
          created: 1000,
          object: 'chat.completion.chunk',
          model: request.model,
          choices: [
            { index: 0, delta: content ? { content } : {}, finish_reason: content ? null : 'stop' },
          ],
          ...(content
            ? {}
            : { usage: { prompt_tokens: 18, completion_tokens: 6, total_tokens: 24 } }),
        }
        res.write('data: ' + JSON.stringify(chunk) + '\n\n')
      }
      res.end('data: [DONE]\n\n')
      return
    }
    res.end(
      JSON.stringify({
        id: 'chatcmpl-local',
        created: 1000,
        object: 'chat.completion',
        model: request.model,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content: JSON.stringify(request.messages).includes('Merci')
                ? 'fr'
                : JSON.stringify({ action: 'opt_out', fields: [] }),
            },
          },
        ],
        usage: { prompt_tokens: 18, completion_tokens: 6, total_tokens: 24 },
      }),
    )
    return
  }
  const tool = request.tools?.[0]?.name
  const text = prompt.includes('Merci')
    ? 'fr'
    : prompt.includes('estación')
      ? 'es'
      : JSON.stringify({ action: mode === 'pass' ? 'opt_out' : 'provide', fields: [] })
  const input =
    tool === 'enqueue'
      ? { id: prompt.match(/[0-9a-f-]{36}/)?.[0], text: 'Take a break.' }
      : { venue: 'North Club' }
  const call = tool && mode === 'pass'
  res.end(
    JSON.stringify({
      content: call
        ? [{ type: 'tool-call', toolName: tool, toolCallId: 'call', input: JSON.stringify(input) }]
        : [{ type: 'text', text }],
      finishReason: { unified: call ? 'tool-calls' : 'stop' },
      usage: {
        inputTokens: { total: 99, noCache: 99, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 11, text: 11, reasoning: 0 },
      },
      warnings: [],
    }),
  )
})
const read = (path) => readFileSync(join(cwd, path), 'utf8')
const write = (path, data) => writeFileSync(join(cwd, path), data)
async function run(args, code = 0, overrides = {}) {
  let output
  try {
    output = {
      ...(await exec(process.execPath, args, {
        cwd,
        env: { ...env, ...overrides },
        timeout: 60000,
      })),
      code: 0,
    }
  } catch (error) {
    output = error
  }
  const log = output.stdout + output.stderr
  assert(!log.includes(key), 'The provider key was printed')
  assert.equal(output.code, code, log)
  return log
}
function results() {
  const path = '.evalkit/runs/' + JSON.parse(read('.evalkit/latest.json')).id
  const data = read(path + '/results.jsonl')
  const report = read(path + '/report.html')
  assert(!data.includes(key) && !report.includes(key), 'Provider key in run artifacts')
  assert(!JSON.parse(read(path + '/manifest.json')).fixturePricing)
  return data
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  for (const target of ['workers', 'live']) {
    await run([cli, 'init', '--' + target])
    const path = 'evalkit-' + target + '/model.ts'
    const template = read(path)
    const adapted = template
      .replace('https://ai-gateway.vercel.sh', origin)
      .replace('createGateway({ apiKey })', "createGateway({ apiKey, baseURL: '" + origin + "' })")
    assert(adapted.includes('baseURL') && !adapted.includes('ai-gateway.vercel.sh'))
    write(path, adapted)
  }
  assert.match(
    await run([cli, 'describe', 'language.fr', '--live'], 0, { EVAL_AGENT_MODEL: '' }),
    /French/,
  )
  assert.match(await run([cli, 'list', '--live'], 0, { AI_GATEWAY_API_KEY: '' }), /language.fr/)
  assert.match(
    await run([cli, 'run', '--live'], 2, { AI_GATEWAY_API_KEY: '' }),
    /Set AI_GATEWAY_API_KEY/,
  )
  assert.match(await run([demo, '--live'], 1, { EVAL_AGENT_MODEL: '' }), /Set EVAL_AGENT_MODEL/)
  assert.match(await run([demo, '--live'], 1, { AI_GATEWAY_API_KEY: '' }), /Set AI_GATEWAY_API_KEY/)
  assert.equal(requests.length, 0)
  assert.match(await run([demo]), /3\/3 passed/)
  assert.equal(requests.length, 0, 'Offline demo contacted the provider')
  await run([demo, '--live'])
  const rows = results()
  assert.deepEqual(rows.map((row) => row.id).sort(), [
    'club.offline',
    'scheduled.retry',
    'workflow.unsubscribe',
  ])
  assert.equal(requests.length, 3)
  for (const row of rows) {
    assert.equal(row.status, 'passed')
    assert.equal(row.usage.usd, null)
    assert.equal(row.usage.input, 99)
    assert.equal(row.usage.output, 11)
    assert.equal(row.spans.find((span) => span.type === 'model').name, model)
  }
  const reminder = rows.find((row) => row.id === 'scheduled.retry')
  assert.equal(reminder.state.after.deliveries, 1)
  assert.equal(reminder.spans.filter((span) => span.name === 'enqueue').length, 2)
  await run([cli, 'run', '--live'])
  assert.deepEqual(
    results().map((row) => row.status),
    ['passed', 'passed'],
  )
  assert.equal(requests.length, 5)
  for (const req of requests) {
    assert.equal(req.headers.authorization, 'Bearer ' + key)
    assert.equal(req.headers['ai-language-model-id'], model)
    assert.equal(req.path, '/language-model')
  }
  mode = 'fail'
  await run([demo, '--live'], 1)
  assert.equal(requests.length, 8)
  assert.deepEqual(
    results().map((row) => row.status),
    ['failed', 'failed', 'failed'],
  )
  mode = 'error'
  await run([demo, '--live', '-t', 'opt out'], 1)
  assert.equal(requests.length, 9)
  assert.deepEqual(
    results().map((row) => row.status),
    ['error'],
  )
  await run([cli, 'run', '--live', '--id', 'language.fr'], 2)
  assert.equal(requests.length, 10)
  assert.equal(results()[0].status, 'error')
  // Swap both adapters without touching either scenario file.
  mode = 'pass'
  const direct = `import { createOpenAI } from '@ai-sdk/openai'
export const provider = {
  origin: '${origin}',
  apiKeyEnv: 'EVALKIT_TEST_KEY',
  createModel: (id, apiKey) => createOpenAI({ apiKey, baseURL: '${origin}/v1' }).chat(id),
}`
  const directEnv = {
    EVALKIT_TEST_KEY: key,
    AI_GATEWAY_API_KEY: '',
    EVAL_AGENT_MODEL: 'direct-test',
  }
  write('evalkit-workers/model.ts', direct)
  write('evalkit-live/model.ts', direct)
  await run([demo, '--live', '-t', 'opt out'], 0, directEnv)
  assert.equal(results()[0].usage.input, 18)
  await run([cli, 'run', '--live', '--id', 'language.fr'], 0, directEnv)
  assert.equal(results()[0].usage.output, 6)
  assert.equal(requests.length, 12)
  for (const request of requests.slice(-2)) {
    assert.equal(request.path, '/v1/chat/completions')
    assert.equal(request.request.model, 'direct-test')
    assert.equal(request.headers.authorization, 'Bearer ' + key)
  }
  // Exercise a streamed response through the generated Workers config and a real SDK adapter.
  write(
    'evalkit-workers/stream.worker.ts',
    `
import { streamText } from 'ai'
import { defineWorkerSuite, user, agentBudget } from '@leitware/evalkit/cloudflare'
import { traceModel } from '@leitware/evalkit/ai'
import { test } from '@leitware/evalkit/vitest'
import { modelFor, evalOptions } from './runtime.js'
const suite = defineWorkerSuite({
  name: 'Greeting', tools: {}, state: () => ({}), bindings: () => ({}),
  createAgent: () => async ctx => {
    const model = modelFor(() => { throw Error('Expected the local streaming provider') })
    const result = streamText({ model: traceModel(ctx, model), prompt: 'Greet me.', abortSignal: ctx.signal, maxRetries: 0 })
    let reply = ''
    for await (const chunk of result.textStream) reply += chunk
    return reply
  },
})
test.eval(suite.scenario({
  id: 'stream.greeting', name: 'Streams a morning greeting',
  description: 'When the user asks for a greeting, the agent streams the full reply.',
  user: user.script('Greet me.'),
  expect: [
    suite.check('Complete reply', ({messages}) => messages.at(-1)?.content === 'Good morning'),
    agentBudget({calls: 1, tokens: 24}),
  ],
}), evalOptions)
`,
  )
  await run([demo, '--live', '-t', 'morning greeting'], 0, directEnv)
  const [streamed] = results()
  assert.equal(streamed.usage.output, 6)
  assert.equal(streamed.spans.find((s) => s.type === 'model').output.streaming, true)
  assert.equal(requests.at(-1).request.stream, true)
  assert.equal(requests.length, 13)
  // A bad allowlist must not let the Worker send the key to another origin.
  write(
    'evalkit-workers/model.ts',
    direct.replace(`origin: '${origin}'`, `origin: 'https://example.invalid'`),
  )
  await run([demo, '--live', '-t', 'opt out'], 1, directEnv)
  assert.equal(requests.length, 13)
  assert.equal(results()[0].status, 'error')
  console.log('Live Workers and Node starters passed with two local AI SDK transports')
} finally {
  server.close()
  rmSync(cwd, { recursive: true, force: true })
}
