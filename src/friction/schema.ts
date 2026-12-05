import type { ValidationIssue } from '../core/errors'
import type { TraceEvent } from '../events/schema'
import { z } from 'zod'
import { formatValidationIssues, GreenhornError, toValidationIssues } from '../core/errors'
import { eventTypeSchema } from '../events/schema'
import { frictionCategorySchema, isInfrastructureCategory } from './taxonomy'

export const FRICTION_SCHEMA_VERSION = 1

export const FINDING_SOURCES = [
  'rule',
  'llm',
] as const

export type FindingSource = (typeof FINDING_SOURCES)[number]

export const findingSourceSchema = z.enum(FINDING_SOURCES)

export const FINDING_KINDS = [
  'friction',
  'infrastructure',
] as const

export type FindingKind = (typeof FINDING_KINDS)[number]

export const findingKindSchema = z.enum(FINDING_KINDS)

export const SEVERITIES = [
  'low',
  'medium',
  'high',
] as const

export type Severity = (typeof SEVERITIES)[number]

export const severitySchema = z.enum(SEVERITIES)

/**
 * A finding must point at the events that justify it. `eventType` is checked
 * against the trace so a model cannot cite a sequence number with the wrong
 * kind of event.
 */
export const frictionEvidenceSchema = z.object({
  seq: z.number().int().nonnegative(),
  eventType: eventTypeSchema,
  description: z.string().trim().min(1).optional(),
})

export type FrictionEvidence = z.infer<typeof frictionEvidenceSchema>

const findingShape = {
  id: z.string().trim().min(1),
  source: findingSourceSchema,
  kind: findingKindSchema,
  category: frictionCategorySchema,
  severity: severitySchema,
  confidence: z.number().finite().min(0).max(1),
  title: z.string().trim().min(1),
  detail: z.string().trim().min(1),
  suggestion: z.string().trim().min(1).optional(),
  /** The rule that produced a rule-based finding. */
  signal: z.string().trim().min(1).optional(),
  evidence: z.array(frictionEvidenceSchema).min(1, 'every finding needs at least one evidence reference'),
}

export const frictionFindingSchema = z.object(findingShape).superRefine((finding, ctx) => {
  const expectsInfrastructure = isInfrastructureCategory(finding.category)

  if (expectsInfrastructure && finding.kind !== 'infrastructure') {
    ctx.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'infrastructure_failure findings must use kind "infrastructure"',
    })
  }

  if (!expectsInfrastructure && finding.kind === 'infrastructure') {
    ctx.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'only infrastructure_failure findings may use kind "infrastructure"',
    })
  }
})

export type Finding = z.infer<typeof frictionFindingSchema>

/**
 * The shape a model is allowed to return. Identity, source, and kind are
 * assigned by the analyzer after validation.
 */
export const llmFindingSchema = z.object({
  category: frictionCategorySchema,
  severity: severitySchema,
  confidence: z.number().finite().min(0).max(1),
  title: z.string().trim().min(1),
  detail: z.string().trim().min(1),
  suggestion: z.string().trim().min(1).optional(),
  evidence: z.array(frictionEvidenceSchema).min(1, 'every finding needs at least one evidence reference'),
}).strict()

export type LlmFinding = z.infer<typeof llmFindingSchema>

export const llmFrictionResponseSchema = z.object({
  findings: z.array(llmFindingSchema),
}).strict()

export type LlmFrictionResponse = z.infer<typeof llmFrictionResponseSchema>

export const frictionReportSchema = z.object({
  version: z.literal(FRICTION_SCHEMA_VERSION),
  runId: z.string().trim().min(1),
  generatedAt: z.iso.datetime({ offset: true }),
  model: z.string().trim().min(1),
  modelVersion: z.string().trim().min(1).optional(),
  promptVersion: z.string().trim().min(1),
  findings: z.array(frictionFindingSchema),
})

export type FrictionReport = z.infer<typeof frictionReportSchema>

export class FrictionValidationError extends GreenhornError {
  readonly issues: readonly ValidationIssue[]

  constructor(target: 'finding' | 'findings' | 'response' | 'report', issues: readonly ValidationIssue[], options?: ErrorOptions) {
    super('FRICTION_INVALID', `Invalid friction ${target}:\n${formatValidationIssues(issues)}`, options)
    this.issues = issues
  }
}

export function parseFrictionFinding(input: unknown): Finding {
  const result = frictionFindingSchema.safeParse(input)
  if (!result.success)
    throw new FrictionValidationError('finding', toValidationIssues(result.error))
  return result.data
}

export function parseFrictionFindings(input: unknown): Finding[] {
  const result = z.array(frictionFindingSchema).safeParse(input)
  if (!result.success)
    throw new FrictionValidationError('findings', toValidationIssues(result.error))
  return result.data
}

export function parseLlmFrictionResponse(input: unknown): LlmFrictionResponse {
  const result = llmFrictionResponseSchema.safeParse(input)
  if (!result.success)
    throw new FrictionValidationError('response', toValidationIssues(result.error))
  return result.data
}

export function parseFrictionReport(input: unknown): FrictionReport {
  const result = frictionReportSchema.safeParse(input)
  if (!result.success)
    throw new FrictionValidationError('report', toValidationIssues(result.error))
  return result.data
}

export interface GroundingResult {
  findings: Finding[]
  /** Findings whose evidence did not point at a real event. */
  dropped: Finding[]
}

/**
 * Keeps only evidence that references an existing event of the stated type.
 * A finding that loses all of its evidence is dropped instead of being
 * reported without support.
 */
export function groundFindings(
  findings: readonly Finding[],
  events: readonly TraceEvent[],
): GroundingResult {
  const eventsBySeq = new Map(events.map(event => [event.seq, event]))
  const grounded: Finding[] = []
  const dropped: Finding[] = []

  for (const finding of findings) {
    const evidence = finding.evidence.filter((reference) => {
      const event = eventsBySeq.get(reference.seq)
      return event?.type === reference.eventType
    })

    if (evidence.length === 0) {
      dropped.push(finding)
      continue
    }

    grounded.push({
      ...finding,
      evidence,
    })
  }

  return { findings: grounded, dropped }
}
