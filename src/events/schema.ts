import type { ValidationIssue } from '../core/errors'
import { z } from 'zod'
import { formatValidationIssues, GreenhornError, toValidationIssues } from '../core/errors'
import { runOutcomeSchema } from '../core/outcome'
import { runSpecSchema } from '../core/run-spec'

export const TRACE_SCHEMA_VERSION = 1

/**
 * The event vocabulary for a trace. Later phases may add event types, but
 * silently inventing one is not allowed.
 */
export const EVENT_TYPES = [
  'run.started',
  'run.finished',
  'step.started',
  'step.finished',
  'model.request',
  'model.response',
  'tool.call',
  'tool.result',
  'command.started',
  'command.finished',
  'verification.started',
  'verification.finished',
  'error',
] as const

export type EventType = (typeof EVENT_TYPES)[number]

export const eventTypeSchema = z.enum(EVENT_TYPES)

/**
 * The narrow sink the agent and run layers write through. Persistence and
 * sequence numbers belong to the caller, not the producer.
 */
export type TraceEventSink = (type: EventType, data?: Record<string, unknown>) => void

const isoDateTimeSchema = z.iso.datetime({ offset: true })

export const traceEventSchema = z.object({
  version: z.literal(TRACE_SCHEMA_VERSION),
  runId: z.string().min(1),
  seq: z.number().int().nonnegative(),
  timestamp: isoDateTimeSchema,
  type: eventTypeSchema,
  data: z.record(z.string(), z.unknown()).default({}),
})

export const traceSchema = z.object({
  version: z.literal(TRACE_SCHEMA_VERSION),
  runId: z.string().min(1),
  spec: runSpecSchema,
  startedAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.nullable().default(null),
  outcome: runOutcomeSchema.nullable().default(null),
  events: z.array(traceEventSchema),
})

export type TraceEvent = z.infer<typeof traceEventSchema>
export type Trace = z.infer<typeof traceSchema>

export class TraceValidationError extends GreenhornError {
  readonly issues: readonly ValidationIssue[]

  constructor(target: 'event' | 'trace', issues: readonly ValidationIssue[], options?: ErrorOptions) {
    super('TRACE_INVALID', `Invalid trace ${target}:\n${formatValidationIssues(issues)}`, options)
    this.issues = issues
  }
}

export function parseTraceEvent(input: unknown): TraceEvent {
  const result = traceEventSchema.safeParse(input)
  if (!result.success)
    throw new TraceValidationError('event', toValidationIssues(result.error))
  return result.data
}

export function parseTrace(input: unknown): Trace {
  const result = traceSchema.safeParse(input)
  if (!result.success)
    throw new TraceValidationError('trace', toValidationIssues(result.error))
  return result.data
}
