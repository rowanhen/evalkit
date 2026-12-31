import type { z } from 'zod'

export type Message = { id: string; session?: string; role: 'user' | 'assistant'; content: string }
export type Status = 'passed' | 'failed' | 'error' | 'inconclusive'
export type Kind =
  | 'mock'
  | 'schema'
  | 'agent'
  | 'provider'
  | 'grader'
  | 'simulator'
  | 'timeout'
  | 'assertion'
  | 'configuration'
export interface Failure {
  kind: Kind
  code: string
  message: string
  evidence: string[]
}
export interface Usage {
  input: number
  cachedInput: number
  output: number
  usd: number | null
  hits: number
  incomplete?: true
}
export type SpanType = 'agent' | 'tool' | 'model' | 'simulator' | 'judge'
export interface Span {
  /** The source supplied an event, without a measured per-step timestamp. */
  observed?: boolean
  id: string
  parentId?: string
  type: SpanType
  name: string
  startMs: number
  durationMs: number
  status: 'ok' | 'error' | 'fault' | 'running'
  input: unknown
  output?: unknown
  usage?: Usage
}
export interface Verdict {
  pass: boolean
  reason: string
  evidence: string[]
  score?: number
}
export interface Grade extends Verdict {
  name: string
}
export interface Definition {
  /** Original capture date for a previously completed run. */
  recordedAt?: string
  id: string
  name: string
  description: string
  tags: string[]
  checks: string[]
  tools: string[]
  mocks: string[]
  goal: string
  suite: string
}
export interface Result extends Definition {
  schemaVersion: 1
  status: Status
  iteration: number
  durationMs: number
  messages: Message[]
  spans: Span[]
  grades: Grade[]
  failures: Failure[]
  usage: Usage
  state: { before: unknown; after: unknown }
}
export interface ResponseCache {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
}
export interface Options {
  cache?: ResponseCache
  cacheDir?: string | false
  timeoutMs?: number
  iteration?: number
  redact?: (key: string, value: unknown) => unknown
}
export interface Evaluation extends Definition {
  run(options?: Options): Promise<Result>
}
export interface StructuredModel {
  /** Include provider, model, prompt revision and generation settings. */
  key: string
  generate<T>(
    prompt: string,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<{ value: T; usage: Usage }>
}
export interface Ask {
  <T>(
    role: 'simulator' | 'judge',
    model: StructuredModel,
    prompt: string,
    schema: z.ZodType<T>,
  ): Promise<T>
}
export interface ScenarioUser {
  trigger?: string
  goal: string
  maxTurns: number
  next(messages: readonly Message[], ask: Ask): Promise<string | null> | string | null
}
export type Tools = Record<string, { input: z.ZodType; output: z.ZodType; description: string }>
export type ToolName<T extends Tools> = keyof T & string
export type Input<T extends Tools, K extends ToolName<T>> = z.output<T[K]['input']>
export type Output<T extends Tools, K extends ToolName<T>> = z.output<T[K]['output']>
export interface Fault {
  readonly fault: true
  code: string
  message: string
  retryable: boolean
}
export interface Trace {
  readonly signal: AbortSignal
  start(type: SpanType, name: string, input: unknown): Span
  end(span: Span, output: unknown, status?: Span['status'], usage?: Usage): void
}
export interface Context<T extends Tools> extends Trace {
  readonly tools: T
  invoke<K extends ToolName<T>>(name: K, input: Input<T, K>): Promise<Output<T, K>>
  child<R>(name: string, input: unknown, run: (child: Context<T>) => Promise<R>): Promise<R>
}
export type Stub<T extends Tools, S, K extends ToolName<T>> = (
  input: Input<T, K>,
  state: S,
  ctx: Context<T>,
  call: number,
) => Output<T, K> | Fault | Promise<Output<T, K> | Fault>
export type Stubs<T extends Tools, S> = { [K in ToolName<T>]?: Stub<T, S, K> }
export type Decision =
  | { action: 'reply'; reply: string }
  | { action: 'handoff' | 'opt_out' | 'ignore'; reply: ''; reason?: string }
  | { action: 'workflow'; reply: ''; workflowId: string; reason?: string }
export type Agent<T extends Tools, R extends string | Decision = string> = (
  ctx: Context<T>,
  messages: readonly Message[],
) => Promise<R>
export interface Evidence<S> {
  messages: readonly Message[]
  spans: readonly Span[]
  state: Readonly<S>
  goal: string
  ask: Ask
}
export interface Check<S> {
  name: string
  evaluate: (data: Evidence<S>) => boolean | Verdict | Promise<boolean | Verdict>
}
export interface ScenarioText {
  id: string
  /** Short behaviour title, such as “Explains a calendar outage”. */
  name: `${string} ${string} ${string}`
  description: `When ${string}, ${string}.`
}
export interface Scenario<T extends Tools, S> extends ScenarioText {
  tags?: string[]
  user: ScenarioUser
  mocks?: Stubs<T, S>
  expect: readonly Check<S>[]
}
export interface Suite<T extends Tools, S> {
  /** Optional per-turn labels for multi-session reports. */
  sessions?: readonly string[]
  name: string
  tools: T
  state: () => S
  createAgent: (
    state: S,
    signal: AbortSignal,
  ) => Agent<T, string | Decision> | Promise<Agent<T, string | Decision>>
}
export interface Run {
  fixturePricing?: boolean
  sourceCheckout?: boolean
  schemaVersion: 1
  id: string
  started: string
  durationMs: number
  results: Result[]
}

/** A completed turn from an application-owned simulator or a saved conversation. */
export interface ObservedTurn {
  user: string
  decision: Decision
  events?: readonly {
    type: 'tool' | 'model'
    name: string
    input?: unknown
    output?: unknown
    status?: 'ok' | 'fault' | 'error'
    usage?: Usage
  }[]
}
export interface Conversation<S> extends ScenarioText {
  recordedAt?: string
  suite: string
  goal: string
  tags?: string[]
  tools?: readonly string[]
  run: (signal: AbortSignal) => Promise<{ turns: readonly ObservedTurn[]; state: S }>
  expect: readonly Check<S>[]
}
