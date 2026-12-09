import type { VerifiedRunResult } from '../../run/orchestrator'
import type { NetworkPolicy } from '../../sandbox/types'
import process from 'node:process'
import { defineCommand } from 'citty'
import { createGeminiProvider } from '../../agent/providers/gemini'
import { GreenhornError } from '../../core/errors'
import { runVerified } from '../../run/orchestrator'
import { reportRun } from '../../run/report-run'
import { installSandboxSignalHandlers, withSandbox } from '../../sandbox/cleanup'
import { createSandbox } from '../../sandbox/factory'
import { DEFAULT_COMMAND_TIMEOUT_MS } from '../../sandbox/limits'
import { createVercelProvider } from '../../sandbox/vercel/sandbox'
import { logger } from '../../utils/logger'
import { parseRunCommandOptions, runArgsDef } from '../options/parse-run-args'

function networkLabel(policy: NetworkPolicy): string {
  return policy.mode === 'allowlist'
    ? `allowlist (${policy.domains.join(', ')})`
    : policy.mode
}

export const runCommand = defineCommand({
  meta: {
    name: 'run',
    description: 'Run an agent against a goal and verify the result',
  },
  args: runArgsDef,
  async run({ rawArgs }) {
    try {
      const { spec, runner } = await parseRunCommandOptions(rawArgs)

      if (runner.dryRun) {
        process.stdout.write(`${JSON.stringify({ spec, runner }, null, 2)}\n`)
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
      let result: VerifiedRunResult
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

      const artifacts = await reportRun(result, {
        provider,
        outDir: runner.outDir,
        analyze: runner.analyze,
        environment: {
          Source: runner.sourcePath,
          Sandbox: `${sandbox.provider}:${sandbox.id}`,
          Network: networkLabel(runner.network),
        },
      })

      const friction = artifacts.findings.filter(finding => finding.kind === 'friction').length
      const infrastructure = artifacts.findings.length - friction

      logger.info(`Run ${result.runId}: ${result.outcome} (verification ${result.verification.status})`)
      logger.info(`Findings: ${artifacts.findings.length} (${friction} friction, ${infrastructure} infrastructure)`)
      if (artifacts.analysisError)
        logger.warn(`Friction analysis fell back to rule signals: ${artifacts.analysisError}`)
      if (artifacts.written.markdownPath)
        logger.info(`Markdown report: ${artifacts.written.markdownPath}`)
      if (artifacts.written.htmlPath)
        logger.info(`HTML report: ${artifacts.written.htmlPath}`)
      logger.info(`Trace: ${result.tracePath ?? runner.tracePath}`)
    }
    catch (error) {
      if (!(error instanceof GreenhornError))
        throw error
      logger.error(error.message)
      process.exitCode = 1
    }
  },
})
