import process from 'node:process'
import { defineCommand } from 'citty'
import { GreenhornError } from '../../core/errors'
import { logger } from '../../utils/logger'
import { parseRunArgs, runArgsDef } from '../options/parse-run-args'

export const runCommand = defineCommand({
  meta: {
    name: 'run',
    description: 'Run an agent against a goal and verify the result',
  },
  args: runArgsDef,
  async run({ rawArgs }) {
    try {
      const spec = await parseRunArgs(rawArgs)
      process.stdout.write(`${JSON.stringify(spec, null, 2)}\n`)
    }
    catch (error) {
      if (!(error instanceof GreenhornError))
        throw error
      logger.error(error.message)
      process.exitCode = 1
    }
  },
})
