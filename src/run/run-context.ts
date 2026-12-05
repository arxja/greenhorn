import type { AgentLimits } from '../agent/limits'
import type { TraceEvent, TraceEventSink } from '../events/schema'
import { TRACE_SCHEMA_VERSION } from '../events/schema'
import { createRunId } from '../utils/id'

export interface RunLimits extends AgentLimits {
  maxCostUsd: number
}

export interface RunContextOptions {
  runId?: string
  limits: RunLimits
  now?: () => Date
  /** Receives every event as it is recorded, for example a JSONL writer. */
  onEvent?: (event: TraceEvent) => void
}

/**
 * Per-run state shared by the agent loop and the verification/reporting
 * phases. Events stay in memory and are optionally mirrored to a sink such as
 * JSONL writer.
 */
export interface RunContext {
  readonly runId: string
  readonly limits: RunLimits
  readonly events: readonly TraceEvent[]
  readonly record: TraceEventSink
}

export function createRunContext(options: RunContextOptions): RunContext {
  const runId = options.runId ?? createRunId()
  const now = options.now ?? (() => new Date())
  const events: TraceEvent[] = []
  let seq = 0

  const record: TraceEventSink = (type, data = {}) => {
    const event: TraceEvent = {
      version: TRACE_SCHEMA_VERSION,
      runId,
      seq,
      timestamp: now().toISOString(),
      type,
      data,
    }

    events.push(event)
    options.onEvent?.(event)
    seq += 1
  }

  return {
    runId,
    limits: options.limits,
    events,
    record,
  }
}
