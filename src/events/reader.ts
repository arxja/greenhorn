import type { Trace, TraceEvent } from './schema'
import { readFile } from 'node:fs/promises'
import { isRunOutcome } from '../core/outcome'
import {
  parseTrace,
  parseTraceEvent,
  TRACE_SCHEMA_VERSION,
  TraceValidationError,
} from './schema'

/**
 * Parses a JSONL trace. Blank lines are ignored so trailing newlines and
 * hand-edited files stay readable.
 */
export function parseTraceEvents(contents: string): TraceEvent[] {
  const events: TraceEvent[] = []
  const lines = contents.split(/\r?\n/)

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim()
    if (trimmed === '')
      continue

    let raw: unknown
    try {
      raw = JSON.parse(trimmed)
    }
    catch (error) {
      throw new TraceValidationError('event', [
        { path: `line ${index + 1}`, message: 'must contain valid JSON' },
      ], { cause: error })
    }

    events.push(parseTraceEvent(raw))
  }

  return events
}

export async function readTraceEvents(filePath: string): Promise<TraceEvent[]> {
  return parseTraceEvents(await readFile(filePath, 'utf8'))
}

/**
 * Rebuilds the single-trace object from the event stream. `run.started` is the
 * source of the run specification, and the last `run.finished` supplies the
 * final outcome.
 */
export function traceFromEvents(events: readonly TraceEvent[]): Trace {
  if (events.length === 0) {
    throw new TraceValidationError('trace', [
      { path: '(file)', message: 'must contain at least one event' },
    ])
  }

  const runId = events[0].runId

  for (const [index, event] of events.entries()) {
    if (event.runId !== runId) {
      throw new TraceValidationError('trace', [
        { path: `events.${index}.runId`, message: 'all events must belong to the same run' },
      ])
    }

    const previous = events[index - 1]
    if (previous && event.seq <= previous.seq) {
      throw new TraceValidationError('trace', [
        { path: `events.${index}.seq`, message: 'sequence numbers must increase' },
      ])
    }
  }

  const started = events.find(event => event.type === 'run.started')
  if (!started) {
    throw new TraceValidationError('trace', [
      { path: 'events', message: 'missing run.started event' },
    ])
  }

  const finished = events.findLast(event => event.type === 'run.finished')
  const outcome = finished?.data.outcome

  if (outcome !== undefined && outcome !== null && !isRunOutcome(outcome)) {
    throw new TraceValidationError('trace', [
      { path: 'outcome', message: 'must be a run outcome' },
    ])
  }

  return parseTrace({
    version: TRACE_SCHEMA_VERSION,
    runId,
    spec: started.data.spec,
    startedAt: started.timestamp,
    finishedAt: finished?.timestamp ?? null,
    outcome: outcome ?? null,
    events,
  })
}

export async function readTrace(filePath: string): Promise<Trace> {
  return traceFromEvents(await readTraceEvents(filePath))
}
