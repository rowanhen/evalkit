import type { ScenarioText } from './types.js'
/** Keep automation keys separate from user-facing behaviour specifications. */
export function validateScenarioText(value: {
  id: string
  name: string
  description: string
}): asserts value is ScenarioText {
  const { id, name, description } = value
  const words = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0
  const singleLine = (text: string) => text.trim() === text && !/[\r\n\t]|\s{2,}/u.test(text)
  const problems: string[] = []
  if (
    typeof name !== 'string' ||
    !singleLine(name) ||
    name.length > 64 ||
    words(name) < 3 ||
    !/^\p{Lu}/u.test(name) ||
    /[_.#/:!?]|\b(?:test|scenario|example|todo|untitled)\s*\d*$/i.test(name) ||
    /[;,\-]$/u.test(name) ||
    name.toLowerCase() === id.toLowerCase()
  ) {
    problems.push(
      'name must be a sentence-case behaviour title (3+ words, at most 64 characters, no IDs or trailing punctuation). Example: “Explains a calendar outage”',
    )
  }
  const match = typeof description === 'string' && /^When (.+?), (.+)\.$/u.exec(description)
  if (
    !match ||
    description.length > 160 ||
    !singleLine(description) ||
    words(match[1]!) < 2 ||
    words(match[2]!) < 3 ||
    /[.!?](?:\s|$)/.test(description.slice(0, -1))
  ) {
    problems.push(
      'description must be one sentence of at most 160 characters in the form “When <condition>, <expected outcome>.” Example: “When the calendar is offline, the assistant offers to retry later.”',
    )
  }
  if (problems.length) throw new TypeError('Invalid scenario “' + id + '” — ' + problems.join('\n'))
}
