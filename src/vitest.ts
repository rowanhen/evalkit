import { test as base } from 'vitest'
import type { Evaluation, Options } from './types.js'

export const test = {
  eval(scenario: Evaluation, options: Options = {}) {
    base(
      scenario.name,
      async ({ task }) => {
        const result = await scenario.run(options)
        Object.assign(task.meta, { evalkitResult: JSON.stringify(result) })
        if (result.status !== 'passed')
          throw Error(
            JSON.stringify(
              { id: result.id, status: result.status, failures: result.failures },
              null,
              2,
            ),
          )
      },
      (options.timeoutMs ?? 60000) + 1000,
    )
  },
}
