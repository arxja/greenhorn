import type { RunSpec } from '../core/run-spec'
import type { EventType, Trace, TraceEvent } from '../events/schema'
import type { Finding } from '../friction/schema'
import type { FrictionCategory } from '../friction/taxonomy'
import type { RunSummary, TimelineEntry, TimelineMetrics, VerificationSummary } from './timeline'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { GreenhornError } from '../core/errors'
import { runFrictionSignals } from '../friction/signals'
import { renderHtmlReport } from './html'
import { renderMarkdownReport } from './markdown'
import { buildTimeline, computeMetrics, summarizeRun } from './timeline'

export * from './html'
export * from './markdown'
export * from './timeline'

export interface ReportModelDetails {
  provider?: string
  name?: string
  version?: string
  promptVersion?: string
}

export interface ReportSuggestion {
  title: string
  suggestion: string
  category: FrictionCategory
}

export interface ReportData {
  runId: string
  generatedAt: string
  spec: RunSpec
  model: ReportModelDetails
  /** Labeled environment details such as sandbox provider or Node version. */
  environment: Record<string, string>
  run: RunSummary
  verification: VerificationSummary | null
  metrics: TimelineMetrics
  timeline: TimelineEntry[]
  findings: Finding[]
  frictionFindings: Finding[]
  infrastructureFindings: Finding[]
  suggestions: ReportSuggestion[]
  droppedFindings: Finding[]
}

export interface ReportInput {
  trace: Trace
  /** Defaults to the deterministic rule-based findings for the trace. */
  findings?: readonly Finding[]
  /** Model findings rejected during grounding, shown for transparency. */
  droppedFindings?: readonly Finding[]
  /** Extra environment details, for example Node or OS versions. */
  environment?: Record<string, string | undefined>
  generatedAt?: Date
}

export type ReportFormat = 'markdown' | 'html'

export const REPORT_FORMATS = ['markdown', 'html'] as const

/**
 * Parses a CLI format list such as `md,html` or `both`.
 */
export function parseReportFormats(raw: string): ReportFormat[] {
  if (raw.trim() === '' || raw === 'both')
    return [...REPORT_FORMATS]

  const formats: ReportFormat[] = []
  for (const value of raw.split(',').map(part => part.trim()).filter(Boolean)) {
    if (value === 'markdown' || value === 'md') {
      if (!formats.includes('markdown'))
        formats.push('markdown')
      continue
    }

    if (value === 'html') {
      if (!formats.includes('html'))
        formats.push('html')
      continue
    }

    throw new ReportError(`Unknown report format "${value}". Use markdown, html, or both.`)
  }

  if (formats.length === 0)
    throw new ReportError('At least one report format must be requested.')

  return formats
}

export interface WriteReportOptions {
  outDir: string
  /** Defaults to both formats. */
  formats?: readonly ReportFormat[]
}

export interface WrittenReport {
  markdownPath?: string
  htmlPath?: string
}

/**
 * A report cannot be built because its inputs or output options are invalid.
 */
export class ReportError extends GreenhornError {
  constructor(message: string, options?: ErrorOptions) {
    super('REPORT_INVALID', message, options)
  }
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

function stringArrayField(data: Record<string, unknown>, key: string): string[] | undefined {
  const value = data[key]
  if (!Array.isArray(value))
    return undefined
  const strings = value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
  return strings.length > 0
    ? strings
    : undefined
}

function eventOfType(trace: Trace, type: EventType): TraceEvent | undefined {
  return trace.events.find(event => event.type === type)
}

function lastEventOfType(trace: Trace, type: EventType): TraceEvent | undefined {
  return trace.events.findLast(event => event.type === type)
}

function modelDetails(trace: Trace): ReportModelDetails {
  const started = eventOfType(trace, 'run.started')?.data ?? {}
  const request = lastEventOfType(trace, 'model.request')?.data ?? {}

  const provider = stringField(started, 'provider') ?? stringField(request, 'provider')
  const name = stringField(started, 'model') ?? stringField(request, 'model')
  const version = stringField(started, 'modelVersion') ?? stringField(request, 'modelVersion')
  const promptVersion = stringField(started, 'promptVersion') ?? stringField(request, 'promptVersion')

  return {
    ...(provider
      ? { provider }
      : {}),
    ...(name
      ? { name }
      : {}),
    ...(version
      ? { version }
      : {}),
    ...(promptVersion
      ? { promptVersion }
      : {}),
  }
}

function environmentDetails(
  trace: Trace,
  extra: Record<string, string | undefined> = {},
): Record<string, string> {
  const started = eventOfType(trace, 'run.started')?.data ?? {}
  const sandbox = isRecord(started.sandbox)
    ? started.sandbox
    : {}
  const details: Record<string, string> = {}

  const sandboxProvider = stringField(sandbox, 'provider')
  if (sandboxProvider)
    details['Sandbox provider'] = sandboxProvider

  const sandboxId = stringField(sandbox, 'id')
  if (sandboxId)
    details['Sandbox id'] = sandboxId

  const profile = isRecord(started.profile)
    ? started.profile
    : {}
  const profileLabel = stringField(profile, 'name') ?? stringField(profile, 'id')
  if (profileLabel)
    details.Profile = profileLabel

  const profileId = stringField(profile, 'id')
  if (profileId)
    details['Profile id'] = profileId

  const profileCapabilities = stringArrayField(profile, 'capabilities')
  if (profileCapabilities)
    details.Capabilities = profileCapabilities.join(', ')

  const persona = isRecord(started.persona)
    ? started.persona
    : {}
  const personaLabel = stringField(persona, 'name') ?? stringField(persona, 'id')
  if (personaLabel)
    details.Persona = personaLabel

  for (const [label, value] of Object.entries(extra)) {
    if (value !== undefined && value.trim() !== '')
      details[label] = value
  }

  return details
}

function collectSuggestions(findings: readonly Finding[]): ReportSuggestion[] {
  const seen = new Set<string>()
  const suggestions: ReportSuggestion[] = []

  for (const finding of findings) {
    if (!finding.suggestion)
      continue

    const key = finding.suggestion.trim()
    if (seen.has(key))
      continue

    seen.add(key)
    suggestions.push({
      title: finding.title,
      suggestion: finding.suggestion,
      category: finding.category,
    })
  }

  return suggestions
}

/**
 * Assembles the data shared by the Markdown and HTML renderers. Findings are
 * split into documentation friction and infrastructure problems so the report
 * does not blame the documentation for a harness failure.
 */
export function buildReport(input: ReportInput): ReportData {
  const { trace } = input
  const findings = [
    ...(input.findings ?? runFrictionSignals(trace.events)),
  ]
  const run = summarizeRun(trace)

  return {
    runId: trace.runId,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    spec: trace.spec,
    model: modelDetails(trace),
    environment: environmentDetails(trace, input.environment),
    run,
    verification: run.verification,
    metrics: computeMetrics(trace),
    timeline: buildTimeline(trace),
    findings,
    frictionFindings: findings.filter(finding => finding.kind === 'friction'),
    infrastructureFindings: findings.filter(finding => finding.kind === 'infrastructure'),
    suggestions: collectSuggestions(findings),
    droppedFindings: [
      ...(input.droppedFindings ?? []),
    ],
  }
}

export interface RenderedReport {
  markdown: string
  html: string
}

/** Renders both report formats from one assembled data object. */
export function renderReport(data: ReportData): RenderedReport {
  return {
    markdown: renderMarkdownReport(data),
    html: renderHtmlReport(data),
  }
}

function safeFileBase(runId: string): string {
  return runId.replace(/[^\w.-]+/g, '_')
}

/**
 * Writes the requested formats into `outDir` using the run id as the file
 * base name, for example `run_123.md` and `run_123.html`.
 */
export async function writeReport(
  data: ReportData,
  options: WriteReportOptions,
): Promise<WrittenReport> {
  const formats = options.formats ?? REPORT_FORMATS
  if (formats.length === 0)
    throw new ReportError('At least one report format must be requested.')

  await mkdir(options.outDir, { recursive: true })
  const base = safeFileBase(data.runId)
  const written: WrittenReport = {}

  if (formats.includes('markdown')) {
    const markdownPath = join(options.outDir, `${base}.md`)
    await writeFile(markdownPath, renderMarkdownReport(data), 'utf8')
    written.markdownPath = markdownPath
  }

  if (formats.includes('html')) {
    const htmlPath = join(options.outDir, `${base}.html`)
    await writeFile(htmlPath, renderHtmlReport(data), 'utf8')
    written.htmlPath = htmlPath
  }

  return written
}
