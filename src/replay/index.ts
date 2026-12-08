import type { RunOutcome } from '../core/outcome'
import type { Trace, TraceEvent } from '../events/schema'
import type { Finding } from '../friction/schema'
import type { ReportData } from '../report'
import type { OutcomeClassification } from '../verification/classifier'
import type { VerificationResult, VerificationStatus } from '../verification/verifier'
import { GreenhornError } from '../core/errors'
import { isRunOutcome } from '../core/outcome'
import { readTrace } from '../events/reader'
import { runFrictionSignals } from '../friction/signals'
import { buildReport } from '../report'
import { classifyOutcome } from '../verification/classifier'

export class ReplayError extends GreenhornError {
  constructor(message: string, options?: ErrorOptions) {
    super('REPLAY_INVALID', message, options)
  }
}

export interface ReplayTraceOptions {
  /**
   * Timestamp embedded in the regenerated report. Defaults to the trace's
   * finish time (or start time when the trace did not finish), which keeps
   * replay deterministic.
   */
  generatedAt?: Date
  /** Extra environment details to include in the report. */
  environment?: Record<string, string | undefined>
}

export interface ReplayResult {
  trace: Trace
  /** Outcome recorded in the trace, if any. */
  recordedOutcome: RunOutcome | null
  /** Outcome recomputed from recorded agent/verification events. */
  recomputedClassification: OutcomeClassification | null
  /** Deterministic rule-based findings recomputed from the trace. */
  findings: Finding[]
  report: ReportData
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: unknown): string | undefined {
  if (typeof value !== 'string')
    return undefined
  const trimmed = value.trim()
  return trimmed === ''
    ? undefined
    : value
}

function readOutcome(value: unknown): RunOutcome | undefined {
  return isRunOutcome(value)
    ? value
    : undefined
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

function readExitCode(value: unknown): number | null {
  if (value === null)
    return null
  return readNumber(value) ?? null
}

function readBoolean(value: unknown): boolean {
  return value === true
}

function readVerificationStatus(value: unknown): VerificationStatus | undefined {
  if (value === 'passed' || value === 'failed' || value === 'error')
    return value
  return undefined
}

function readVerificationData(data: Record<string, unknown>, fallbackCommand: string): VerificationResult | undefined {
  const status = readVerificationStatus(data.status)
  if (!status)
    return undefined

  const command = readString(data.command) ?? fallbackCommand
  const stdout = readString(data.stdout) ?? ''
  const stderr = readString(data.stderr) ?? ''
  const durationMs = readNumber(data.durationMs) ?? 0
  const error = readString(data.error)

  return {
    command,
    status,
    exitCode: readExitCode(data.exitCode),
    stdout,
    stderr,
    durationMs,
    timedOut: readBoolean(data.timedOut),
    stdoutTruncated: readBoolean(data.stdoutTruncated),
    stderrTruncated: readBoolean(data.stderrTruncated),
    ...(error
      ? { error }
      : {}),
  }
}

function readVerification(trace: Trace): VerificationResult | undefined {
  const verified = trace.events.findLast(event => event.type === 'verification.finished')
  if (verified)
    return readVerificationData(verified.data, trace.spec.verifyCommand)

  // Older or partially written traces may only carry the summary attached to
  // `run.finished`.
  const finished = trace.events.findLast(event => event.type === 'run.finished')
  if (finished && isRecord(finished.data.verification))
    return readVerificationData(finished.data.verification, trace.spec.verifyCommand)

  return undefined
}

function readFinishOutcome(event: TraceEvent): RunOutcome | undefined {
  if (event.type !== 'tool.call' || event.data.name !== 'finish')
    return undefined
  if (!isRecord(event.data.input))
    return undefined
  return readOutcome(event.data.input.outcome)
}

function readAgentOutcome(trace: Trace): RunOutcome | undefined {
  // Prefer the explicit agent outcome recorded at run finish.
  const finished = trace.events.findLast(event => event.type === 'run.finished')
  if (finished && isRecord(finished.data)) {
    const agentOutcome = readOutcome(finished.data.agentOutcome)
    if (agentOutcome)
      return agentOutcome
  }

  // Fall back to finish tool-call evidence.
  for (const event of [...trace.events].reverse()) {
    const outcome = readFinishOutcome(event)
    if (outcome)
      return outcome
  }

  return undefined
}

function recomputeClassification(
  trace: Trace,
): OutcomeClassification | null {
  const verification = readVerification(trace)
  const agentOutcome = readAgentOutcome(trace)
  if (!verification || !agentOutcome)
    return null
  return classifyOutcome(agentOutcome, verification)
}

/**
 * Replays a recorded trace without calling a model or touching a sandbox.
 * This recomputes deterministic outputs (outcome classification, rule
 * findings, timeline/report data) from the event stream.
 */
export async function replayTrace(
  tracePath: string,
  options: ReplayTraceOptions = {},
): Promise<ReplayResult> {
  const trace = await readTrace(tracePath)
  const findings = runFrictionSignals(trace.events)
  const generatedAt = options.generatedAt ?? new Date(trace.finishedAt ?? trace.startedAt)
  const report = buildReport({
    trace,
    findings,
    generatedAt,
    ...(options.environment
      ? { environment: options.environment }
      : {}),
  })

  return {
    trace,
    recordedOutcome: trace.outcome,
    recomputedClassification: recomputeClassification(trace),
    findings,
    report,
  }
}

export async function replayTraces(
  tracePaths: readonly string[],
  options: ReplayTraceOptions = {},
): Promise<ReplayResult[]> {
  const results: ReplayResult[] = []
  for (const tracePath of tracePaths)
    results.push(await replayTrace(tracePath, options))
  return results
}

export interface ReplayConsistencySummary {
  runs: number
  outcomes: Partial<Record<RunOutcome, number>>
  recomputedOutcomes: Partial<Record<RunOutcome, number>>
  consistentWithRecording: number
  inconsistentWithRecording: number
  /** Most common recomputed outcome, or null when unavailable. */
  majorityOutcome: RunOutcome | null
  majorityCount: number
}

function incrementOutcome(
  counts: Partial<Record<RunOutcome, number>>,
  outcome: RunOutcome,
): void {
  counts[outcome] = (counts[outcome] ?? 0) + 1
}

function findMajority(
  counts: Partial<Record<RunOutcome, number>>,
): { outcome: RunOutcome | null, count: number } {
  let outcome: RunOutcome | null = null
  let count = 0

  for (const [candidate, candidateCount] of Object.entries(counts) as [RunOutcome, number][]) {
    if (candidateCount > count) {
      outcome = candidate
      count = candidateCount
    }
  }

  return { outcome, count }
}

export interface ReplayConsistencyInput {
  /** Outcome recorded in the trace, if any. */
  recordedOutcome: RunOutcome | null
  /** Recomputed classification, or null when the trace is incomplete. */
  recomputedClassification: { outcome: RunOutcome } | null
}

export function summarizeReplayConsistency(
  results: readonly ReplayConsistencyInput[],
): ReplayConsistencySummary {
  const outcomes: Partial<Record<RunOutcome, number>> = {}
  const recomputedOutcomes: Partial<Record<RunOutcome, number>> = {}
  let consistentWithRecording = 0
  let inconsistentWithRecording = 0

  for (const result of results) {
    if (result.recordedOutcome)
      incrementOutcome(outcomes, result.recordedOutcome)

    const recomputed = result.recomputedClassification?.outcome
    if (!recomputed)
      continue

    incrementOutcome(recomputedOutcomes, recomputed)
    if (!result.recordedOutcome)
      continue

    if (result.recordedOutcome === recomputed)
      consistentWithRecording += 1
    else
      inconsistentWithRecording += 1
  }

  const majority = findMajority(recomputedOutcomes)
  return {
    runs: results.length,
    outcomes,
    recomputedOutcomes,
    consistentWithRecording,
    inconsistentWithRecording,
    majorityOutcome: majority.outcome,
    majorityCount: majority.count,
  }
}
