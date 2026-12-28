import { test } from '@leitware/evalkit/vitest'
import scenarios from '../examples/assistant.eval.js'
for (const scenario of scenarios) test.eval(scenario)
