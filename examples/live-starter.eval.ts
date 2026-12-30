import { defineSuite, user } from '@leitware/evalkit'
import { aiAgent, type LiveModelFactory } from '@leitware/evalkit/ai'

// Replace these rows and the instructions with your own task. Evalkit supplies the model.
export default function scenarios(createModel: LiveModelFactory) {
  const suite = defineSuite({
    name: 'Language detection',
    tools: {},
    state: () => ({}),
    createAgent: () =>
      aiAgent({
        model: createModel(),
        instructions:
          'Identify the language of the message. Respond with just its two-letter ISO 639-1 code.',
        maxSteps: 1,
      }),
  })
  const cases = [
    { language: 'French', text: 'Merci pour votre aide.', code: 'fr' },
    { language: 'Spanish', text: '¿Dónde está la estación?', code: 'es' },
  ]
  return cases.map(({ language, text, code }) =>
    suite.scenario({
      id: 'language.' + code,
      name: `Identifies a message in ${language}`,
      description: `When the message is in ${language}, the agent returns the correct language code.`,
      user: user.script(text),
      expect: [
        suite.check(
          'Returns only ' + code,
          ({ messages }) => messages.at(-1)?.content.trim().toLowerCase() === code,
        ),
      ],
    }),
  )
}
