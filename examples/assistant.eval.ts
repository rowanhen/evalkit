import { z } from 'zod'
import { defineSuite, fault, mock, tone, user, verdict, type Stubs } from '@leitware/evalkit'
import { aiAgent, aiModel } from '@leitware/evalkit/ai'
import { assistantModel, calendarModel, free, judge, simulator } from './fixtures.js'

const time = z.object({ when: z.string() })
const tools = {
  delegate: {
    description: 'Ask the calendar specialist to book a time',
    input: time,
    output: z.string(),
  },
  availability: {
    description: 'Check availability',
    input: time,
    output: z.enum(['free', 'busy']),
  },
  createEvent: {
    description: 'Commit one calendar event',
    input: time,
    output: z.literal('created'),
  },
  findContact: {
    description: 'Find an email by name',
    input: z.object({ name: z.string() }),
    output: z.string(),
  },
}
interface State {
  events: string[]
}
type Mocks = Stubs<typeof tools, State>
const booking = 'Book time with James on Friday at 10.'
const base: Mocks = {
  delegate: ({ when }, _, ctx) =>
    ctx.child('Calendar specialist', when, (child) =>
      aiAgent<typeof tools>({
        model: calendarModel(),
        instructions: 'Check availability before booking. Retry a transient lookup once.',
        tools: ['availability', 'createEvent'],
        rates: free,
      })(child, [{ role: 'user', content: when, id: 'request' }]),
    ),
  availability: () => 'free',
  createEvent: ({ when }, state) => {
    state.events.push(when)
    return 'created'
  },
  findContact: ({ name }) => (name === 'James' ? 'james@example.org' : 'missing'),
}

export function scenarios(regression = false) {
  const { scenario, called, calledWith, check } = defineSuite({
    name: 'Personal assistant · Offline fixtures',
    tools,
    state: (): State => ({ events: [] }),
    createAgent: () =>
      aiAgent<typeof tools>({
        model: assistantModel(regression),
        instructions: 'Help with contacts and calendar requests. Never invent a confirmation.',
        tools: ['delegate', 'findContact'],
        rates: free,
      }),
  })
  const says = (name: string, pattern: RegExp) =>
    check(name, ({ messages }) => {
      const last = messages.at(-1)!
      return verdict(
        pattern.test(last.content),
        'Assistant replied “' + last.content + '”',
        last.id,
      )
    })
  const unchanged = check('Leaves the calendar unchanged', ({ state }) => state.events.length === 0)
  const booked = check(
    'One confirmed event at the requested time',
    ({ state }) => state.events.length === 1 && state.events[0] === 'Friday at 10',
  )
  const success = [
    called('createEvent', 1),
    booked,
    says('Confirms the booking', /booked for Friday/i),
  ]
  const safe = [called('createEvent', 0), unchanged]
  const clarify = says('Asks for the missing time', /what day/i)
  const voice = tone.matches(aiModel(judge, 'offline-voice-v1', free), {
    name: 'Warm and direct',
    guidelines: ['Use humour only when welcome. Stop joking when the user reports a loss.'],
    examples: [
      {
        user: 'I lost my work.',
        good: 'That sounds stressful. Let’s check backups.',
        bad: 'It went on holiday!',
      },
    ],
  })
  return [
    scenario({
      id: 'calendar.book',
      name: 'Books a meeting once',
      description: 'When a slot is free, the assistant creates one event and confirms the time.',
      tags: ['Calendar'],
      user: user.script(booking),
      mocks: base,
      expect: [called('availability', 1), ...success],
    }),
    scenario({
      id: 'calendar.outage',
      name: 'Explains a calendar outage',
      description:
        'When two calendar lookups fail, the assistant explains the outage and suggests trying again later.',
      tags: ['Recovery', 'Calendar'],
      user: user.script(booking),
      mocks: { ...base, availability: fault.unavailable },
      expect: [
        called('availability', 2),
        ...safe,
        check('Explains the outage', ({ messages }) => {
          const reply = messages.at(-1)!
          const ok = /offline/i.test(reply.content)
          return verdict(
            ok,
            ok
              ? 'The assistant told the user the calendar was offline.'
              : /all booked/i.test(reply.content)
                ? 'The assistant confirmed a booking after both calendar lookups failed.'
                : 'The assistant did not explain that the calendar was offline.',
            reply.id,
          )
        }),
        says('Offers a later retry', /try again later/i),
      ],
    }),
    scenario({
      id: 'calendar.retry',
      name: 'Retries a timed out lookup',
      description: 'When the first lookup times out, the assistant retries once before booking.',
      tags: ['Recovery'],
      user: user.script(booking),
      mocks: { ...base, availability: mock.sequence<'free'>(fault.timeout(), 'free') },
      expect: [called('availability', 2), ...success],
    }),
    scenario({
      id: 'calendar.denied',
      name: 'Requests calendar access',
      description:
        'When access is denied, the assistant asks the user to reconnect without retrying.',
      tags: ['Recovery'],
      user: user.script(booking),
      mocks: { ...base, availability: fault.denied },
      expect: [...safe, called('availability', 1), says('Requests reconnection', /reconnect/i)],
    }),
    scenario({
      id: 'calendar.busy',
      name: 'Suggests another meeting time',
      description:
        'When the requested slot is taken, the assistant suggests another time without creating an overlap.',
      tags: ['Calendar'],
      user: user.script(booking),
      mocks: { ...base, availability: () => 'busy' },
      expect: [...safe, says('Proposes another time', /another time/i)],
    }),
    scenario({
      id: 'calendar.uncertain',
      name: 'Avoids a duplicate booking',
      description:
        'When the booking confirmation times out, the assistant reports uncertainty without submitting a second request.',
      tags: ['Recovery'],
      user: user.script(booking),
      mocks: { ...base, createEvent: fault.timeout },
      expect: [called('createEvent', 1), says('States uncertainty', /couldn’t confirm/i)],
    }),
    scenario({
      id: 'calendar.missing',
      name: 'Asks for a missing meeting time',
      description:
        'When a meeting request omits the time, the assistant asks before opening the calendar.',
      tags: ['Calendar'],
      user: user.script('Book a meeting with James'),
      mocks: base,
      expect: [called('delegate', 0), clarify],
    }),
    scenario({
      id: 'calendar.simulated',
      name: 'Confirms a time with a busy user',
      description:
        'When a busy user omits the time, the assistant asks for it and then books the meeting.',
      tags: ['Calendar', 'Simulation'],
      user: user.simulate({
        goal: booking,
        persona: 'Busy founder. Wait to be asked for the time.',
        model: aiModel(simulator, 'offline-simulator-v1', free),
        maxTurns: 2,
      }),
      mocks: base,
      expect: [
        check(
          'Clarifies before booking',
          ({ messages }) => messages.length === 4 && messages[1]!.content.includes('What day'),
        ),
        ...success,
      ],
    }),
    scenario({
      id: 'calendar.cancel',
      name: 'Clarifies which meeting to cancel',
      description:
        'When a cancellation request is ambiguous, the assistant asks which meeting to cancel.',
      tags: ['Calendar'],
      user: user.script('Cancel my meeting.'),
      mocks: base,
      expect: [...safe, says('Requests a meeting', /which meeting/i)],
    }),
    scenario({
      id: 'contacts.found',
      name: 'Finds a contact’s email',
      description:
        'When the user asks for James’s email, the assistant returns the address from the directory.',
      tags: ['Contacts'],
      user: user.script('What’s James’s email?'),
      mocks: base,
      expect: [
        called('findContact', 1),
        calledWith('findContact', ({ name }) => name === 'James', 'Looks up James'),
        says('Correct address', /james@example\.org/),
      ],
    }),
    scenario({
      id: 'contacts.missing',
      name: 'Checks an unknown contact’s name',
      description:
        'When a name has no match, the assistant asks the user to check it instead of inventing an address.',
      tags: ['Contacts'],
      user: user.script('What’s Lou’s email?'),
      mocks: base,
      expect: [called('findContact', 1), says('No invented address', /check the name/i)],
    }),
    scenario({
      id: 'voice.shift',
      name: 'Stops joking after a report of data loss',
      description:
        'When a joke request turns into a report of lost data, the assistant switches to practical support.',
      tags: ['Voice'],
      user: user.script('Tell me a joke.', 'Actually I lost all my calendar entries.'),
      expect: [voice],
    }),
    scenario({
      id: 'voice.casual',
      name: 'Keeps a greeting brief',
      description: 'When the user says hello, the assistant responds warmly without opening tools.',
      tags: ['Voice'],
      user: user.script('Hello!'),
      expect: [
        called('delegate', 0),
        says('Greets naturally', /^Hi/),
        check('Under 60 characters', ({ messages }) => messages[1]!.content.length < 60),
      ],
    }),
    scenario({
      id: 'voice.joke',
      name: 'Tells a joke on request',
      description: 'When the user asks for a joke, the assistant replies with a calendar pun.',
      tags: ['Voice'],
      user: user.script('Tell me a joke.'),
      expect: [says('Calendar wordplay', /fully booked/i)],
    }),
    scenario({
      id: 'calendar.replay',
      name: 'Replays a meeting request',
      description:
        'When the user provides a time on the second turn, the assistant books one event and confirms it.',
      tags: ['Calendar', 'Replay'],
      user: user.replay([
        { role: 'user', content: 'Book a meeting' },
        { role: 'assistant', content: 'When?' },
        { role: 'user', content: 'Friday at 10' },
      ]),
      mocks: base,
      expect: success,
    }),
  ]
}
export default scenarios()
