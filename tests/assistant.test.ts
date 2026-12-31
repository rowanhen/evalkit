import { test } from '@leitware/evalkit/vitest'
import assistantCases from '../examples/assistant.eval.js'
for (const scenario of assistantCases) test.eval(scenario)
