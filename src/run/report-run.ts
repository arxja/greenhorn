import type { ModelProvider } from '../agent/providers/types'
import type { FrictionAnalysisResult } from '../friction/analyzer'
import type { Finding } from '../friction/schema'
import type { ReportData, WrittenReport } from '../report'
import type { VerifiedRunResult } from './orchestrator'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { errorMessage } from '../core/errors'
import { analyzeFriction } from '../friction/analyzer'
import { runFrictionSignals } from '../friction/signals'
import { buildReport, writeReport } from '../report'

export interface ReportRunOptions {
  provider: ModelProvider
  outDir: string
  /** Set to false to skip the model pass and use rule signals only. */
  analyze?: boolean
  environment?: Record<string, string | undefined>
  generatedAt?: Date
}

export interface ReportRunResult {
  analysis?: FrictionAnalysisResult
  /** Present when the model analysis failed and rule signals were used instead. */
  analysisError?: string
  findings: readonly Finding[]
  droppedFindings: readonly Finding[]
  report: ReportData
  written: WrittenReport
  findingsPath: string
  metaPath: string
}

/**
 * Turns a finished verified run into the artifacts a maintainer reads:
 * findings JSON, run metadata, and the Markdown/HTML reports. A failed model
 * analysis degrades to the deterministic rule signals instead of losing the
 * completed run.
 */
export async function reportRun(
  run: VerifiedRunResult,
  options: ReportRunOptions,
): Promise<ReportRunResult> {
  let analysis: FrictionAnalysisResult | undefined
  let analysisError: string | undefined
  let findings: readonly Finding[]

  if (options.analyze === false) {
    findings = runFrictionSignals(run.trace.events)
  }
  else {
    try {
      analysis = await analyzeFriction(run.trace, { provider: options.provider })
      findings = analysis.findings
    }
    catch (error) {
      analysisError = errorMessage(error)
      findings = runFrictionSignals(run.trace.events)
    }
  }

  const droppedFindings = analysis?.droppedFindings ?? []
  const report = buildReport({
    trace: run.trace,
    findings,
    droppedFindings,
    ...(options.environment
      ? { environment: options.environment }
      : {}),
    ...(options.generatedAt
      ? { generatedAt: options.generatedAt }
      : {}),
  })

  await mkdir(options.outDir, { recursive: true })
  const written = await writeReport(report, { outDir: options.outDir })

  const findingsPath = join(options.outDir, 'findings.json')
  await writeFile(findingsPath, `${JSON.stringify(findings, null, 2)}\n`, 'utf8')

  const metaPath = join(options.outDir, 'meta.json')
  await writeFile(metaPath, `${JSON.stringify({
    runId: run.runId,
    generatedAt: report.generatedAt,
    spec: run.trace.spec,
    outcome: run.outcome,
    classification: run.classification,
    agent: {
      outcome: run.agent.outcome,
      stopReason: run.agent.stopReason,
      summary: run.agent.summary,
      steps: run.agent.steps,
      usage: run.agent.usage,
      costUsd: run.agent.costUsd,
    },
    verification: run.verification,
    durationMs: run.durationMs,
    model: {
      provider: options.provider.name,
      name: options.provider.model,
      version: options.provider.version ?? null,
    },
    analysis: analysis
      ? {
          model: analysis.model,
          modelVersion: analysis.modelVersion ?? null,
          promptVersion: analysis.promptVersion,
          usage: analysis.usage,
          costUsd: analysis.costUsd,
        }
      : null,
    analysisError: analysisError ?? null,
    environment: report.environment,
    artifacts: {
      tracePath: run.tracePath ?? null,
      findingsPath,
      markdownPath: written.markdownPath ?? null,
      htmlPath: written.htmlPath ?? null,
    },
  }, null, 2)}\n`, 'utf8')

  return {
    ...(analysis
      ? { analysis }
      : {}),
    ...(analysisError
      ? { analysisError }
      : {}),
    findings,
    droppedFindings,
    report,
    written,
    findingsPath,
    metaPath,
  }
}
