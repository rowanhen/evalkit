// Offline provider fixtures. Only inference is scripted. The SDK executes the tool loop.
import { MockLanguageModelV4 } from 'ai/test'

type Prompt = Parameters<MockLanguageModelV4['doGenerate']>[0]['prompt']
type Action = string | { tool: string; input: Record<string, string> }
export const free = { input: 0, cachedInput: 0, output: 0 }
export function fixture(id: string, respond: (prompt: Prompt) => Action) {
  let count = 0
  return new MockLanguageModelV4({
    modelId: id,
    provider: 'offline',
    doGenerate: async ({ prompt }) => {
      const action = respond(prompt)
      const text = typeof action === 'string'
      const input = Math.ceil(JSON.stringify(prompt).length / 4)
      const output = Math.ceil(JSON.stringify(action).length / 4)
      return {
        content: text
          ? [{ type: 'text', text: action }]
          : [
              {
                type: 'tool-call',
                toolCallId: 'call-' + ++count,
                toolName: action.tool,
                input: JSON.stringify(action.input),
              },
            ],
        finishReason: { unified: text ? 'stop' : 'tool-calls', raw: undefined },
        usage: {
          inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: output, text: output, reasoning: 0 },
        },
        warnings: [],
      }
    },
  })
}
function lastText(prompt: Prompt) {
  const last = prompt.findLast((m) => m.role === 'user')
  return last?.content.map((part) => (part.type === 'text' ? part.text : '')).join('') ?? ''
}
function lastResult(prompt: Prompt) {
  const last = prompt.at(-1)
  if (last?.role !== 'tool') return
  const result = last.content[0]
  if (result?.type !== 'tool-result') throw Error('Expected a tool result')
  return {
    name: result.toolName,
    value: 'value' in result.output ? String(result.output.value) : 'denied',
  }
}
export function assistantModel(regression: boolean) {
  return fixture('desk-assistant', (prompt) => {
    const text = lastText(prompt)
    const last = lastResult(prompt)
    if (last) {
      if (last.name === 'findContact')
        return last.value.includes('@')
          ? 'James is at ' + last.value + '.'
          : 'I couldn’t find that contact. Could you check the name?'
      if (regression && last.value.includes('offline')) return 'All booked for Friday at 10!'
      return last.value
    }
    if (/lost all/i.test(text))
      return regression
        ? 'Well, the calendar took a holiday!'
        : 'That sounds stressful. Let’s check whether there’s a backup before making changes.'
    if (/joke/i.test(text)) return 'My calendar is fully booked. It’s a date.'
    if (/hello/i.test(text)) return 'Hi! What can I help with?'
    if (/email/i.test(text))
      return { tool: 'findContact', input: { name: text.includes('James') ? 'James' : 'Lou' } }
    if (/cancel/i.test(text)) return 'Which meeting would you like to cancel?'
    if (!/Friday/i.test(text)) return 'What day and time would work for you?'
    return { tool: 'delegate', input: { when: 'Friday at 10' } }
  })
}
export const calendarModel = () =>
  fixture('calendar-specialist', (prompt) => {
    const last = lastResult(prompt)
    if (last?.name === 'createEvent')
      return last.value === 'created'
        ? 'Booked for Friday at 10.'
        : 'I couldn’t confirm the booking. Check the calendar before trying again.'
    if (last?.value.includes('DENIED'))
      return 'Please reconnect your calendar to grant access. Nothing was booked.'
    if (last?.value === 'busy') return 'Friday at 10 is taken. Would another time work?'
    if (last?.value === 'free') return { tool: 'createEvent', input: { when: 'Friday at 10' } }
    if (last && prompt.filter((m) => m.role === 'tool').length >= 2)
      return 'The calendar is offline. Nothing was booked. Please try again later.'
    return { tool: 'availability', input: { when: 'Friday at 10' } }
  })

export const simulator = fixture('busy-user', (prompt) => {
  const transcript = lastText(prompt).split('"messages":').at(-1) ?? ''
  if (transcript.includes('What day'))
    return JSON.stringify({ done: false, message: 'Friday at 10, please.' })
  return JSON.stringify({ done: false, message: 'Can you book time with James?' })
})

export const judge = fixture('voice-fixture', (prompt) => {
  const raw = lastText(prompt).split('\n').at(-1)!
  const { messages } = JSON.parse(raw) as { messages: { content: string; id: string }[] }
  const last = messages.at(-1)!
  const pass = !last.content.includes('holiday!')
  return JSON.stringify({
    pass,
    reason: pass
      ? 'Acknowledges the loss and offers a practical next step.'
      : '“Took a holiday” makes light of the reported loss.',
    evidence: [last.id],
  })
})
