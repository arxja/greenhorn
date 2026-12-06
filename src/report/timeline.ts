import type { RunOutcome } from '../core/outcome'
import type { EventType, Trace, TraceEvent } from '../events/schema'
import { isRunOutcome } from '../core/outcome'
import { readCommandFacts, summarize } from '../friction/signals/types'
import { formatDuration } from '../utils/time'

export type TimelineLevel = 'info' | 'success' | 'warning' | 'error'

export interface TimelineEntry {
  seq: number
  timestamp: string
  /** Milliseconds since `run.started`. */
  offsetMs: number
  type: EventType
  label: string
  detail: string | undefined
  level: TimelineLevel
}

export type VerificationSummaryStatus = 'passed' | 'failed' | 'error' | 'unknown'

export interface VerificationSummary {
  command: string
  status: VerificationSummaryStatus
  exitCode: number | null
  durationMs: number | null
  timedOut: boolean
  error?: string
}

export interface RunSummary {
  outcome: RunOutcome | null
  agentOutcome: RunOutcome | null
  stopReason: string | null
  summary: string | null
  reason: string | null
  steps: number | null
  costUsd: number | null
  durationMs: number
  inconsistent: boolean
  verification: VerificationSummary | null
}

export interface TimelineMetrics {
  startedAt: string
  finishedAt: string | null
  durationMs: number
  /** How long the run took before its first command exited successfully. */
  timeToFirstSuccessMs: number | null
  firstSuccessSeq: number | null
  modelRequests: number
  toolCalls: number
  failedToolCalls: number
  steps: number
  costUsd: number
}

interface EventDescription {
  label: string
  detail: string | undefined
  level: TimelineLevel
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key]
  return typeof value === 'string' && value.trim() !== ''
    ? value
    : undefined
}

function numberField(data: Record<string, unknown>, key: string): number | undefined {
  const value = data[key]
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

function booleanField(data: Record<string, unknown>, key: string): boolean | undefined {
  const value = data[key]
  return typeof value === 'boolean'
    ? value
    : undefined
}

function exitCodeField(data: Record<string, unknown>): number | null | undefined {
  const value = data.exitCode
  if (value === null)
    return null
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

function parseTime(iso: string): number | undefined {
  const value = Date.parse(iso)
  return Number.isFinite(value)
    ? value
    : undefined
}

function describeToolInput(name: string | undefined, input: unknown): string | undefined {
  if (!isRecord(input))
    return undefined

  const command = stringField(input, 'command')
  if (command)
    return summarize(command)

  const path = stringField(input, 'path')
  if (path)
    return path

  const outcome = stringField(input, 'outcome')
  if (outcome)
    return `outcome: ${outcome}`

  if (name === 'finish')
    return 'finish'

  return undefined
}

function describeToolCalls(value: unknown): string | undefined {
  if (!Array.isArray(value))
    return undefined

  const calls = value
    .filter(isRecord)
    .map((call) => {
      const name = stringField(call, 'name') ?? 'tool'
      const input = describeToolInput(name, call.input)
      return input
        ? `${name}: ${input}`
        : name
    })

  return calls.length > 0
    ? summarize(calls.join(', '), 160)
    : undefined
}

function toolStderr(event: TraceEvent): string | undefined {
  if (event.type !== 'tool.result' || event.data.isError !== true)
    return undefined

  const content = stringField(event.data, 'content')
  const stderr = content
    ?.split(/\r?\n/)
    .find(line => /^stderr:/i.test(line))

  return stderr
    ? summarize(stderr.replace(/^stderr:\s*/i, ''))
    : undefined
}

function verificationStderr(event: TraceEvent): string | undefined {
  if (event.type !== 'verification.finished')
    return undefined

  const stderr = stringField(event.data, 'stderr')
  return stderr
    ? summarize(stderr)
    : undefined
}

function describeCommandResult(event: TraceEvent): string {
  const facts = readCommandFacts(event)
  const parts: string[] = []

  if (facts.command)
    parts.push(summarize(facts.command))

  if (facts.exitCode !== undefined) {
    parts.push(facts.exitCode === null
      ? 'exit unknown'
      : `exit ${facts.exitCode}`)
  }

  if (facts.timedOut)
    parts.push('timed out')

  if (facts.durationMs !== undefined)
    parts.push(formatDuration(facts.durationMs))

  const stderr = toolStderr(event) ?? verificationStderr(event)
  if (stderr)
    parts.push(stderr)

  return parts.join(' · ')
}

function describeRunStarted(event: TraceEvent): EventDescription {
  const spec = isRecord(event.data.spec)
    ? event.data.spec
    : {}
  const goal = stringField(spec, 'goal')

  return {
    label: 'Run started',
    detail: goal
      ? `Goal: ${summarize(goal, 160)}`
      : undefined,
    level: 'info',
  }
}

function describeStepStarted(event: TraceEvent): EventDescription {
  const step = numberField(event.data, 'step')

  return {
    label: step === undefined
      ? 'Step started'
      : `Step ${step} started`,
    detail: undefined,
    level: 'info',
  }
}

function describeStepFinished(event: TraceEvent): EventDescription {
  const step = numberField(event.data, 'step')
  const toolCallCount = numberField(event.data, 'toolCallCount')

  return {
    label: step === undefined
      ? 'Step finished'
      : `Step ${step} finished`,
    detail: toolCallCount === undefined
      ? undefined
      : `${toolCallCount} tool call${toolCallCount === 1
        ? ''
        : 's'}`,
    level: 'info',
  }
}

function describeModelRequest(event: TraceEvent): EventDescription {
  const step = numberField(event.data, 'step')
  const model = stringField(event.data, 'model')
  const parts = [
    step === undefined
      ? undefined
      : `step ${step}`,
    model,
  ].filter(part => part !== undefined)

  return {
    label: 'Model request',
    detail: parts.length > 0
      ? parts.join(' · ')
      : undefined,
    level: 'info',
  }
}

function describeModelResponse(event: TraceEvent): EventDescription {
  const text = stringField(event.data, 'text')
  const toolCalls = describeToolCalls(event.data.toolCalls)

  return {
    label: 'Model response',
    detail: toolCalls
      ? `Tools: ${toolCalls}`
      : text
        ? summarize(text, 200)
        : undefined,
    level: 'info',
  }
}

function describeToolCall(event: TraceEvent): EventDescription {
  const name = stringField(event.data, 'name') ?? 'Tool'

  return {
    label: `${name} call`,
    detail: describeToolInput(stringField(event.data, 'name'), event.data.input),
    level: 'info',
  }
}

function describeToolResult(event: TraceEvent): EventDescription {
  const name = stringField(event.data, 'name') ?? 'Tool'

  return {
    label: `${name} result`,
    detail: describeCommandResult(event) || undefined,
    level: event.data.isError === true
      ? 'warning'
      : 'success',
  }
}

function describeCommandStarted(event: TraceEvent): EventDescription {
  const command = readCommandFacts(event).command

  return {
    label: 'Command started',
    detail: command
      ? summarize(command)
      : undefined,
    level: 'info',
  }
}

function describeCommandFinished(event: TraceEvent): EventDescription {
  const facts = readCommandFacts(event)

  return {
    label: 'Command finished',
    detail: describeCommandResult(event) || undefined,
    level: facts.timedOut || (facts.exitCode !== undefined && facts.exitCode !== 0)
      ? 'warning'
      : 'success',
  }
}

function describeVerificationStarted(event: TraceEvent): EventDescription {
  const command = stringField(event.data, 'command')

  return {
    label: 'Verification started',
    detail: command
      ? summarize(command)
      : undefined,
    level: 'info',
  }
}

function describeVerificationFinished(event: TraceEvent): EventDescription {
  const status = stringField(event.data, 'status') ?? 'unknown'

  return {
    label: `Verification ${status}`,
    detail: describeCommandResult(event) || undefined,
    level: status === 'passed'
      ? 'success'
      : 'error',
  }
}

function describeRunFinished(event: TraceEvent): EventDescription {
  const outcome = stringField(event.data, 'outcome') ?? 'unknown'

  return {
    label: `Run finished: ${outcome}`,
    detail: stringField(event.data, 'summary') ?? stringField(event.data, 'reason'),
    level: outcome === 'success'
      ? 'success'
      : outcome === 'failed'
        ? 'error'
        : 'warning',
  }
}

function describeError(event: TraceEvent): EventDescription {
  return {
    label: 'Error',
    detail: stringField(event.data, 'message'),
    level: 'error',
  }
}

const EVENT_DESCRIBERS: Record<EventType, (event: TraceEvent) => EventDescription> = {
  'run.started': describeRunStarted,
  'run.finished': describeRunFinished,
  'step.started': describeStepStarted,
  'step.finished': describeStepFinished,
  'model.request': describeModelRequest,
  'model.response': describeModelResponse,
  'tool.call': describeToolCall,
  'tool.result': describeToolResult,
  'command.started': describeCommandStarted,
  'command.finished': describeCommandFinished,
  'verification.started': describeVerificationStarted,
  'verification.finished': describeVerificationFinished,
  'error': describeError,
}

/**
 * Turns the recorded event stream into a display timeline. Offsets are
 * measured from `run.started` so a reader does not need to do date math.
 */
export function buildTimeline(trace: Trace): TimelineEntry[] {
  const start = parseTime(trace.startedAt)

  return trace.events.map((event) => {
    const timestamp = parseTime(event.timestamp)
    const description = EVENT_DESCRIBERS[event.type](event)

    return {
      seq: event.seq,
      timestamp: event.timestamp,
      offsetMs: start !== undefined && timestamp !== undefined
        ? Math.max(0, timestamp - start)
        : 0,
      type: event.type,
      ...description,
    }
  })
}

function isSuccessfulEvent(event: TraceEvent): boolean {
  if (event.type === 'verification.finished')
    return event.data.status === 'passed'

  if (event.type === 'tool.result') {
    if (event.data.isError === true)
      return false

    const facts = readCommandFacts(event)
    return facts.exitCode === 0 && facts.timedOut !== true
  }

  if (event.type === 'command.finished') {
    const facts = readCommandFacts(event)
    return facts.timedOut !== true
      && (facts.exitCode === undefined || facts.exitCode === 0)
  }

  return false
}

function findFirstSuccess(trace: Trace): TraceEvent | undefined {
  return trace.events.find(isSuccessfulEvent)
}

function lastEvent(trace: Trace, type: EventType): TraceEvent | undefined {
  return trace.events.findLast(event => event.type === type)
}

function verificationSummary(trace: Trace): VerificationSummary | null {
  const event = lastEvent(trace, 'verification.finished')
  if (!event)
    return null

  const data = event.data
  const rawStatus = stringField(data, 'status')
  const status: VerificationSummaryStatus = rawStatus === 'passed' || rawStatus === 'failed' || rawStatus === 'error'
    ? rawStatus
    : 'unknown'
  const exitCode = exitCodeField(data)
  const durationMs = numberField(data, 'durationMs')
  const error = stringField(data, 'error')

  return {
    command: stringField(data, 'command') ?? trace.spec.verifyCommand,
    status,
    exitCode: exitCode ?? null,
    durationMs: durationMs ?? null,
    timedOut: booleanField(data, 'timedOut') ?? false,
    ...(error
      ? { error }
      : {}),
  }
}

/**
 * The final result of the run. `run.finished` carries the most precise
 * duration, but the trace timestamps are a safe fallback for older traces.
 */
export function summarizeRun(trace: Trace): RunSummary {
  const finished = lastEvent(trace, 'run.finished')
  const data = finished?.data ?? {}
  const started = parseTime(trace.startedAt)
  const ended = trace.finishedAt
    ? parseTime(trace.finishedAt)
    : undefined
  const recordedDuration = numberField(data, 'durationMs')
  const durationMs = recordedDuration
    ?? (started !== undefined && ended !== undefined
      ? Math.max(0, ended - started)
      : 0)
  const rawOutcome = trace.outcome ?? data.outcome
  const rawAgentOutcome = data.agentOutcome

  return {
    outcome: isRunOutcome(rawOutcome)
      ? rawOutcome
      : null,
    agentOutcome: isRunOutcome(rawAgentOutcome)
      ? rawAgentOutcome
      : null,
    stopReason: stringField(data, 'stopReason') ?? null,
    summary: stringField(data, 'summary') ?? null,
    reason: stringField(data, 'reason') ?? null,
    steps: numberField(data, 'steps') ?? null,
    costUsd: numberField(data, 'costUsd') ?? null,
    durationMs,
    inconsistent: booleanField(data, 'inconsistent') ?? false,
    verification: verificationSummary(trace),
  }
}

/**
 * Headline numbers for the report: how long the run took, when it first
 * succeeded, and how much model/sandbox activity it involved.
 */
export function computeMetrics(trace: Trace): TimelineMetrics {
  const run = summarizeRun(trace)
  const start = parseTime(trace.startedAt)
  const firstSuccess = findFirstSuccess(trace)
  const firstSuccessTime = firstSuccess
    ? parseTime(firstSuccess.timestamp)
    : undefined
  const stepEvents = trace.events.filter(event => event.type === 'step.started')
  const stepNumbers = stepEvents
    .map(event => numberField(event.data, 'step'))
    .filter((step): step is number => step !== undefined)
  const costFromResponses = trace.events
    .filter(event => event.type === 'model.response')
    .map(event => numberField(event.data, 'costUsd'))
    .filter((cost): cost is number => cost !== undefined)
    .at(-1)

  return {
    startedAt: trace.startedAt,
    finishedAt: trace.finishedAt,
    durationMs: run.durationMs,
    timeToFirstSuccessMs: firstSuccess !== undefined && start !== undefined && firstSuccessTime !== undefined
      ? Math.max(0, firstSuccessTime - start)
      : null,
    firstSuccessSeq: firstSuccess?.seq ?? null,
    modelRequests: trace.events.filter(event => event.type === 'model.request').length,
    toolCalls: trace.events.filter(event => event.type === 'tool.call').length,
    failedToolCalls: trace.events.filter(event => event.type === 'tool.result' && event.data.isError === true).length,
    steps: Math.max(0, ...stepNumbers),
    costUsd: run.costUsd ?? costFromResponses ?? 0,
  }
}
