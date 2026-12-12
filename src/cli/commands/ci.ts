import type { ArgsDef, ParsedArgs } from 'citty'
import type { CiRunItem } from '../../ci/mode'
import type { RunOutcome } from '../../core/outcome'
import process from 'node:process'
import { defineCommand, parseArgs } from 'citty'
import { createGeminiProvider } from '../../agent/providers/gemini'
import { CiError, evaluateCiRuns } from '../../ci/mode'
import { GreenhornError } from '../../core/errors'
import { replayTrace } from '../../replay'
import { runVerified } from '../../run/orchestrator'
import { reportRun } from '../../run/report-run'
import { installSandboxSignalHandlers, withSandbox } from '../../sandbox/cleanup'
import { createSandbox } from '../../sandbox/factory'
import { DEFAULT_COMMAND_TIMEOUT_MS } from '../../sandbox/limits'
import { createVercelProvider } from '../../sandbox/vercel/sandbox'
import { logger } from '../../utils/logger'
import { parseRunCommandOptions, runArgsDef } from '../options/parse-run-args'

const ciArgsDef = {
  ...runArgsDef,
  threshold: {
    type: 'string',
    description: 'Minimum success rate (e.g. 1.0 or 100, or 0.8 for 80%)',
    valueHint: 'rate',
    default: '1.0',
  },
  trace: {
    type: 'string',
    description: 'Evaluate recorded trace(s) instead of running a live agent',
    valueHint: 'trace.jsonl',
  },
} satisfies ArgsDef

export function parseThresholdOption(val: string): number {
  const num = Number(val)
  if (Number.isNaN(num))
    return 1.0
  if (num > 1)
    return num / 100
  return num
}

export const ciCommand = defineCommand({
  meta: {
    name: 'ci',
    description: 'Run Greenhorn in CI mode, enforcing success-rate thresholds and non-zero exit codes on failure',
  },
  args: ciArgsDef,
  async run({ rawArgs }) {
    try {
      const args: ParsedArgs<typeof ciArgsDef> = parseArgs(rawArgs, ciArgsDef)
      const threshold = parseThresholdOption(args.threshold ?? '1.0')

      let outcomes: CiRunItem[] = []

      if (args.trace) {
        const tracePath = String(args.trace)
        const replayed = await replayTrace(tracePath)
        const outcome = (replayed.recomputedClassification?.outcome ?? replayed.recordedOutcome ?? 'failed') as RunOutcome
        outcomes = [
          { outcome },
        ]
      }
      else {
        const { spec, runner } = await parseRunCommandOptions(rawArgs)

        if (runner.dryRun) {
          process.stdout.write(`${JSON.stringify({ spec, runner, threshold }, null, 2)}\n`)
          return
        }

        if (runner.sandbox !== 'vercel') {
          throw new GreenhornError(
            'SANDBOX_PROVIDER_UNAVAILABLE',
            `The ${runner.sandbox} sandbox provider is not implemented yet. Use --sandbox vercel.`,
          )
        }

        const provider = await createGeminiProvider({
          ...(runner.model
            ? { model: runner.model }
            : {}),
        })

        const sandbox = await createSandbox({
          provider: 'vercel',
          sourcePath: runner.sourcePath,
          network: runner.network,
          commandTimeoutMs: Math.max(spec.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS),
          runId: runner.runId,
        }, {
          vercel: createVercelProvider(),
        })

        const disposeSignals = installSandboxSignalHandlers(sandbox)
        let result
        try {
          result = await withSandbox(sandbox, current => runVerified({
            spec,
            sandbox: current,
            provider,
            tracePath: runner.tracePath,
            runId: runner.runId,
          }))
        }
        finally {
          disposeSignals()
        }

        await reportRun(result, {
          provider,
          outDir: runner.outDir,
          analyze: runner.analyze,
        })

        outcomes = [
          { outcome: result.outcome },
        ]
      }

      const evaluation = evaluateCiRuns(outcomes, { minSuccessRate: threshold })
      logger.info(`CI Evaluation: ${evaluation.reason} (${evaluation.successes}/${evaluation.total} successful)`)

      if (!evaluation.passed) {
        throw new CiError(`CI check failed: ${evaluation.reason}`, evaluation)
      }
    }
    catch (error) {
      if (error instanceof CiError) {
        logger.error(error.message)
        process.exitCode = 1
        return
      }
      if (!(error instanceof GreenhornError))
        throw error
      logger.error(error.message)
      process.exitCode = 1
    }
  },
})
