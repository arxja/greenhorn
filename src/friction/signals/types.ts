import type { TraceEvent } from '../../events/schema'
import type { Finding, FrictionEvidence, Severity } from '../schema'
import type { FrictionCategory } from '../taxonomy'
import { frictionFindingSchema } from '../schema'
import { isInfrastructureCategory } from '../taxonomy'

export interface FrictionSignalOptions {
  /** A command at or above this duration is reported as a long wait. */
  longWaitMs: number
  /** How many identical commands trigger the repeated-command signal. */
  repeatedCommandThreshold: number
  /** How many identical error signatures trigger the repeated-error signal. */
  repeatedErrorThreshold: number
}

export const DEFAULT_SIGNAL_OPTIONS: FrictionSignalOptions = {
  longWaitMs: 60_000,
  repeatedCommandThreshold: 2,
  repeatedErrorThreshold: 2,
}

export type SignalDetector = (
  events: readonly TraceEvent[],
  options: FrictionSignalOptions,
) => Finding[]

export interface FrictionSignal {
  name: string
  detect: SignalDetector
}

export interface RuleFindingInput {
  id: string
  signal: string
  category: FrictionCategory
  severity: Severity
  confidence: number
  title: string
  detail: string
  suggestion?: string
  evidence: FrictionEvidence[]
}

/**
 * Rule findings still go through the public schema, which keeps the signal
 * output honest about kinds, severities, and required evidence.
 */
export function createRuleFinding(input: RuleFindingInput): Finding {
  return frictionFindingSchema.parse({
    ...input,
    source: 'rule',
    kind: isInfrastructureCategory(input.category)
      ? 'infrastructure'
      : 'friction',
  })
}

export interface CommandFacts {
  command?: string
  exitCode?: number | null
  timedOut?: boolean
  durationMs?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value
    : undefined
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

function integerField(value: unknown): number | undefined {
  const number = numberField(value)
  return number !== undefined && Number.isInteger(number) && number >= 0
    ? number
    : undefined
}

function exitCodeField(value: unknown): number | null | undefined {
  if (value === null)
    return null
  return numberField(value)
}

const EXIT_CODE_PATTERN = /^exitCode:\s*(null|-?\d+)$/m
const TIMED_OUT_PATTERN = /^timedOut:\s*(true|false)$/m
const DURATION_MS_PATTERN = /^durationMs:\s*(\d+)$/m

function parseCommandContent(content: string, facts: CommandFacts): void {
  const exitCode = EXIT_CODE_PATTERN.exec(content)
  if (exitCode) {
    facts.exitCode = exitCode[1] === 'null'
      ? null
      : Number(exitCode[1])
  }

  const timedOut = TIMED_OUT_PATTERN.exec(content)
  if (timedOut)
    facts.timedOut = timedOut[1] === 'true'

  const durationMs = DURATION_MS_PATTERN.exec(content)
  if (durationMs)
    facts.durationMs = Number(durationMs[1])
}

/**
 * Normalizes the several event shapes that can carry a command result:
 * `tool.result` content, future `command.finished` data, and
 * `verification.finished` data.
 */
export function readCommandFacts(event: TraceEvent): CommandFacts {
  const data = event.data
  const facts: CommandFacts = {}

  const directCommand = stringField(data.command)
  if (directCommand)
    facts.command = directCommand

  const directExitCode = exitCodeField(data.exitCode)
  if (directExitCode !== undefined)
    facts.exitCode = directExitCode

  const directTimedOut = data.timedOut
  if (typeof directTimedOut === 'boolean')
    facts.timedOut = directTimedOut

  const directDuration = integerField(data.durationMs)
  if (directDuration !== undefined)
    facts.durationMs = directDuration

  if (event.type === 'tool.call' && isRecord(data.input)) {
    const inputCommand = stringField(data.input.command)
    if (inputCommand)
      facts.command = inputCommand
  }

  const content = stringField(data.content)
  if (content)
    parseCommandContent(content, facts)

  return facts
}

export function commandFromEvent(event: TraceEvent): string | undefined {
  return readCommandFacts(event).command
}

/**
 * Extracts a stable comparison key from a failed command result. Numbers are
 * collapsed because retries often differ only in ports, versions, or timing.
 */
export function errorSignature(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const stderrIndex = lines.findIndex(line => /^stderr:/i.test(line))
  const candidate = stderrIndex >= 0
    ? [
        lines[stderrIndex].replace(/^stderr:\s*/i, ''),
        ...lines.slice(stderrIndex + 1),
      ].join('\n')
    : lines
        .filter(line => !/^(?:exitCode|timedOut|durationMs|stdout):/i.test(line))
        .join('\n')

  const firstLine = candidate
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(line => line !== '' && line !== '(empty)')

  if (!firstLine)
    return undefined

  return firstLine
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .slice(0, 200)
}

export function errorTextFromEvent(event: TraceEvent): string | undefined {
  if (event.type === 'error')
    return stringField(event.data.message)

  if (event.type === 'tool.result' && event.data.isError === true)
    return stringField(event.data.content)

  if (event.type === 'verification.finished' && event.data.status === 'error')
    return stringField(event.data.error)

  return undefined
}

const INFRASTRUCTURE_PATTERNS = [
  /sandbox/i,
  /\bdocker\b/i,
  /\bvercel\b/i,
  /\bECONNREFUSED\b/i,
  /\bENOTFOUND\b/i,
  /\bETIMEDOUT\b/i,
  /network is unreachable/i,
  /connection refused/i,
  /failed to connect/i,
  /infrastructure/i,
] as const

/**
 * Heuristic yes/no for messages that describe the harness rather than the
 * project's documentation.
 */
export function isInfrastructureMessage(text: string): boolean {
  return INFRASTRUCTURE_PATTERNS.some(pattern => pattern.test(text))
}

export function summarize(text: string, maxLength = 120): string {
  const singleLine = text.replace(/\s+/g, ' ').trim()
  return singleLine.length <= maxLength
    ? singleLine
    : `${singleLine.slice(0, maxLength - 1)}…`
}
