import {
  wrapLanguageModel,
  dynamicTool,
  generateText,
  Output,
  stepCountIs,
  ToolLoopAgent,
  type LanguageModel,
  type LanguageModelUsage,
  type ToolSet,
} from 'ai'
import type { z } from 'zod'
import { ProviderError } from './engine.js'
import type {
  Agent,
  Context,
  Input,
  Span,
  StructuredModel,
  Tools,
  ToolName,
  Trace,
  Usage,
} from './types.js'

/** USD per million tokens, using the input rate for cache writes. */
export interface Rates {
  input: number
  cachedInput: number
  output: number
}
export function price(usage: LanguageModelUsage, rates?: Rates): Usage {
  const { inputTokens, outputTokens, inputTokenDetails } = usage
  const cachedInput = inputTokenDetails.cacheReadTokens ?? 0
  if (
    rates &&
    [rates.input, rates.cachedInput, rates.output].some((n) => !Number.isFinite(n) || n < 0)
  )
    throw new RangeError('Model rates must be non-negative finite numbers')
  if (
    [inputTokens, outputTokens, cachedInput].some(
      (n) => n !== undefined && (!Number.isSafeInteger(n) || n < 0),
    ) ||
    (inputTokens !== undefined && cachedInput > inputTokens)
  )
    throw new RangeError('Invalid model token counts')
  const usd =
    rates && inputTokens !== undefined && outputTokens !== undefined
      ? ((inputTokens - cachedInput) * rates.input +
          cachedInput * rates.cachedInput +
          outputTokens * rates.output) /
        1e6
      : null
  return {
    input: inputTokens ?? 0,
    output: outputTokens ?? 0,
    cachedInput,
    usd,
    hits: 0,
    ...(inputTokens === undefined || outputTokens === undefined
      ? { incomplete: true as const }
      : {}),
  }
}

export function aiModel(model: LanguageModel, key: string, rates?: Rates): StructuredModel {
  return {
    key,
    async generate<T>(prompt: string, schema: z.ZodType<T>, signal: AbortSignal) {
      const response = await generateText({
        model,
        prompt,
        abortSignal: signal,
        maxRetries: 0,
        output: Output.object({ schema }),
      })
      return { value: response.output, usage: price(response.totalUsage, rates) }
    },
  }
}

export interface AgentSettings<T extends Tools> {
  model: LanguageModel
  instructions: string
  tools?: readonly ToolName<T>[]
  rates?: Rates
  maxSteps?: number
}

/** A structural SDK tool for app factories with their own SDK installation. */
export function aiTool<T extends Tools, K extends ToolName<T>>(ctx: Context<T>, name: K) {
  const schema = ctx.tools[name]!
  return {
    description: schema.description,
    inputSchema: schema.input as T[K]['input'],
    execute: (input: Input<T, K>) => ctx.invoke(name, input),
  }
}

/** Supply this ToolSet to an existing agent factory that accepts injected tools. */
export function aiTools<T extends Tools>(
  ctx: Context<T>,
  names: readonly ToolName<T>[] = Object.keys(ctx.tools) as ToolName<T>[],
): ToolSet {
  const tools: ToolSet = {}
  for (const name of names) {
    const schema = ctx.tools[name]!
    tools[name] = dynamicTool({
      description: schema.description,
      inputSchema: schema.input,
      execute: (input) => ctx.invoke(name, input as Input<T, typeof name>),
    })
  }
  return tools
}

/** A new SDK loop per turn. Only tools supplied by the evaluation context can execute. */
export function aiAgent<T extends Tools>(settings: AgentSettings<T>): Agent<T> {
  return async (ctx, messages) => {
    const tools = aiTools(ctx, settings.tools)
    let active: Span | undefined
    const invalid: string[] = []
    const agent = new ToolLoopAgent({
      model: settings.model,
      instructions: settings.instructions,
      tools,
      stopWhen: stepCountIs(settings.maxSteps ?? 6),
      maxRetries: 0,
      onStepStart: ({ modelId, stepNumber }) => {
        active = ctx.start('model', modelId, {
          step: stepNumber + 1,
          instructions: settings.instructions,
          tools: Object.keys(tools),
        })
      },
      onStepEnd: ({ text, toolCalls, usage, finishReason }) => {
        for (const call of toolCalls) if (call.invalid) invalid.push(call.toolName)
        if (active)
          ctx.end(
            active,
            {
              text,
              finishReason,
              toolCalls: toolCalls.map((c) => ({
                name: c.toolName,
                input: c.input,
                invalid: c.invalid ?? false,
              })),
            },
            finishReason === 'error' ? 'error' : 'ok',
            price(usage, settings.rates),
          )
        active = undefined
      },
    })
    const result = await agent
      .generate({
        messages: messages.map(({ role, content }) => ({ role, content })),
        abortSignal: ctx.signal,
      })
      .catch((error: unknown) => {
        if (active) ctx.end(active, String(error), 'error')
        throw new ProviderError(String(error))
      })
    if (invalid.length) throw Error('Invalid SDK tool calls: ' + invalid.join(', '))
    if (result.finishReason === 'error') throw new ProviderError('Model step failed')
    if (!result.text.trim()) throw Error('No final answer. Finish reason: ' + result.finishReason)
    return result.text
  }
}

type ProviderModel = Parameters<typeof wrapLanguageModel>[0]['model']
type WrappedModel = ReturnType<typeof wrapLanguageModel>
type ProviderUsage = Awaited<ReturnType<WrappedModel['doGenerate']>>['usage']

function providerPrice({ inputTokens, outputTokens }: ProviderUsage, rates?: Rates) {
  return price(
    {
      inputTokens: inputTokens.total,
      outputTokens: outputTokens.total,
      totalTokens: undefined,
      inputTokenDetails: {
        cacheReadTokens: inputTokens.cacheRead,
        cacheWriteTokens: inputTokens.cacheWrite,
        noCacheTokens: inputTokens.noCache,
      },
      outputTokenDetails: {
        textTokens: outputTokens.text,
        reasoningTokens: outputTokens.reasoning,
      },
    },
    rates,
  )
}

/** Instrument generateText and streamText without recording provider payloads or private reasoning. */
export function traceModel(
  ctx: Trace,
  model: ProviderModel,
  rates?: Rates,
): ReturnType<typeof wrapLanguageModel> {
  function start(params: Parameters<WrappedModel['doGenerate']>[0]) {
    return ctx.start('model', model.modelId, {
      provider: model.provider,
      messages: params.prompt.length,
      tools: params.tools?.map((t) => t.name) ?? [],
    })
  }
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      async wrapGenerate({ doGenerate, params }) {
        const span = start(params)
        try {
          const result = await doGenerate()
          const tools = result.content.flatMap((p) => (p.type === 'tool-call' ? [p.toolName] : []))
          ctx.end(
            span,
            { finish: result.finishReason.unified, tools },
            result.finishReason.unified === 'error' ? 'error' : 'ok',
            providerPrice(result.usage, rates),
          )
          return result
        } catch (error) {
          ctx.end(span, 'Model generation failed', 'error')
          // Keep the provider error and retry metadata intact for the app's SDK loop.
          throw error
        }
      },
      async wrapStream({ doStream, params }) {
        const span = start(params)
        const started = performance.now()
        const tools: string[] = []
        let firstTextMs: number | undefined
        let sawError = false
        const fail = (reason: string) => {
          if (span.status === 'running') ctx.end(span, reason, 'error')
        }
        try {
          const result = await doStream()
          const reader = result.stream.getReader()
          // Read only on demand. Forward the original chunks and cancellation reason unchanged.
          const stream: typeof result.stream = new ReadableStream(
            {
              async pull(controller) {
                try {
                  const { done, value } = await reader.read()
                  if (done) {
                    fail('Stream ended without a finish event')
                    controller.close()
                    return
                  }
                  if (value.type === 'error') sawError = true
                  if (value.type === 'tool-call') tools.push(value.toolName)
                  if (value.type === 'text-delta' && value.delta && firstTextMs === undefined)
                    firstTextMs = Math.round(performance.now() - started)
                  if (value.type === 'finish' && span.status === 'running') {
                    const finish = value.finishReason.unified
                    ctx.end(
                      span,
                      { finish, tools, streaming: true, firstTextMs },
                      sawError || finish === 'error' ? 'error' : 'ok',
                      providerPrice(value.usage, rates),
                    )
                  }
                  controller.enqueue(value)
                } catch (error) {
                  fail('Model stream failed')
                  controller.error(error)
                }
              },
              cancel(reason) {
                fail('Model stream cancelled')
                return reader.cancel(reason)
              },
            },
            { highWaterMark: 0 },
          )
          return { ...result, stream }
        } catch (error) {
          fail('Model stream failed')
          throw error
        }
      },
    },
  })
}

/** An AI SDK 7 provider shared by the Node and Workers starters. */
export interface LiveProvider {
  /** Only this origin can receive outbound requests in the Workers starter. */
  origin: string
  /** Set to null for a provider that requires no key, such as a local model. */
  apiKeyEnv: string | null
  createModel(modelId: string, apiKey: string): Parameters<typeof traceModel>[1]
}

/** Read only the two settings needed by the provider. Never include these in scenario state. */
export function liveSettings(provider: LiveProvider, env: Record<string, string | undefined>) {
  const modelId = env.EVAL_AGENT_MODEL?.trim()
  if (!modelId) throw Error('Set EVAL_AGENT_MODEL to the model ID for this live run.')
  const apiKey = provider.apiKeyEnv ? env[provider.apiKeyEnv]?.trim() : ''
  if (provider.apiKeyEnv && !apiKey)
    throw Error('Set ' + provider.apiKeyEnv + ' for this live run.')
  return { modelId, apiKey: apiKey ?? '' }
}

/** Remove the configured API key from captured strings, including provider error messages. */
export function redactKey(apiKey: string) {
  return (_key: string, value: unknown) =>
    apiKey && typeof value === 'string' ? value.replaceAll(apiKey, '[redacted]') : value
}

/** Receives a fresh model when the scenario starts. Metadata discovery never needs a key. */
export type LiveModelFactory = () => ReturnType<LiveProvider['createModel']>
