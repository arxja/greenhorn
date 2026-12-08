import type { ArgsDef, ParsedArgs } from 'citty'
import type { RunOutcome } from '../../core/outcome'
import type { ReportFormat } from '../../report'
import { resolve } from 'node:path'
import process from 'node:process'
import { defineCommand, parseArgs } from 'citty'
import { GreenhornError } from '../../core/errors'
import { ReplayError, replayTrace, summarizeReplayConsistency } from '../../replay'
import { parseReportFormats, writeReport } from '../../report'
import { logger } from '../../utils/logger'

const replayArgsDef = {
  trace: {
    type: 'positional',
    description: 'Recorded JSONL trace to replay',
    valueHint: 'trace.jsonl',
    required: false,
  },
  out: {
    type: 'string',
    description: 'Optional directory for regenerated reports',
    valueHint: 'dir',
  },
  format: {
    type: 'string',
    description: 'Report formats when --out is set: markdown, html, or both',
    valueHint: 'format',
    default: 'both',
  },
  json: {
    type: 'boolean',
    description: 'Print machine-readable JSON summary',
    default: false,
  },
} satisfies ArgsDef

export interface ReplayCommandOptions {
  tracePath: string
  outDir?: string
  formats: ReportFormat[]
  json: boolean
}

export function parseReplayArgs(rawArgs: string[], cwd = process.cwd()): ReplayCommandOptions {
  const args: ParsedArgs<typeof replayArgsDef> = parseArgs(rawArgs, replayArgsDef)
  if (!args.trace)
    throw new ReplayError('A trace file is required: greenhorn replay <trace.jsonl>')

  return {
    tracePath: resolve(cwd, args.trace),
    ...(args.out
      ? {
          outDir: resolve(cwd, args.out),
        }
      : {}),
    formats: parseReportFormats(args.format),
    json: args.json === true,
  }
}

function outcomeLabel(outcome: RunOutcome | null | undefined): string {
  return outcome ?? 'unknown'
}

function defaultEnvironment(): Record<string, string> {
  return {
    Node: process.version,
    Platform: `${process.platform} ${process.arch}`,
  }
}

export const replayCommand = defineCommand({
  meta: {
    name: 'replay',
    description: 'Recompute outcome, findings, and reports from a recorded trace',
  },
  args: replayArgsDef,
  async run({ rawArgs }) {
    try {
      const options = parseReplayArgs(rawArgs)
      const result = await replayTrace(options.tracePath, {
        environment: defaultEnvironment(),
      })
      const consistency = summarizeReplayConsistency([result])

      const summary = {
        tracePath: options.tracePath,
        runId: result.trace.runId,
        recordedOutcome: result.recordedOutcome,
        recomputedOutcome: result.recomputedClassification?.outcome ?? null,
        reason: result.recomputedClassification?.reason ?? null,
        inconsistent: result.recomputedClassification?.inconsistent ?? null,
        findings: result.findings.length,
        frictionFindings: result.findings.filter(finding => finding.kind === 'friction').length,
        infrastructureFindings: result.findings.filter(finding => finding.kind === 'infrastructure').length,
        consistency,
      }

      if (options.outDir) {
        const written = await writeReport(result.report, {
          outDir: options.outDir,
          formats: options.formats,
        })
        if (written.markdownPath)
          logger.info(`Markdown report: ${written.markdownPath}`)
        if (written.htmlPath)
          logger.info(`HTML report: ${written.htmlPath}`)
      }

      if (options.json) {
        process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
        return
      }

      logger.info(`Replay ${summary.runId}: recorded=${outcomeLabel(summary.recordedOutcome)} recomputed=${outcomeLabel(summary.recomputedOutcome)}`)
      logger.info(`Findings: ${summary.findings} (${summary.frictionFindings} friction, ${summary.infrastructureFindings} infrastructure)`)
      if (summary.reason)
        logger.info(`Reason: ${summary.reason}`)
    }
    catch (error) {
      if (!(error instanceof GreenhornError))
        throw error
      logger.error(error.message)
      process.exitCode = 1
    }
  },
})
