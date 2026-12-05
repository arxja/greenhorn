import type { TokenUsage } from '../agent/cost'
import type { ModelProvider } from '../agent/providers/types'
import type { Trace } from '../events/schema'
import type { Finding } from './schema'
import type { FrictionSignalOptions } from './signals'
import { estimateCostUsd } from '../agent/cost'
import { buildFrictionAnalysisPrompt, FRICTION_PROMPT_VERSION, FRICTION_SYSTEM_PROMPT } from './prompts'
import { FrictionValidationError, groundFindings, parseFrictionFinding, parseLlmFrictionResponse } from './schema'
import { runFrictionSignals } from './signals'
import { isInfrastructureCategory } from './taxonomy'

export interface FrictionAnalyzerOptions {
  provider: ModelProvider
  /** Overrides for the rule-based signal thresholds. */
  signalOptions?: Partial<FrictionSignalOptions>
  /** Defaults to the built-in analysis prompt. */
  systemPrompt?: string
  signal?: AbortSignal
}

export interface FrictionAnalysisResult {
  runId: string
  /** Rule findings followed by model findings. */
  findings: readonly Finding[]
  signalFindings: readonly Finding[]
  llmFindings: readonly Finding[]
  /** Model findings rejected because their evidence did not match the trace. */
  droppedFindings: readonly Finding[]
  usage: TokenUsage
  costUsd: number
  model: string
  modelVersion?: string
  promptVersion: string
}

function stripCodeFence(text: string): string {
  if (!text.startsWith('```'))
    return text

  const firstNewline = text.indexOf('\n')
  const lastFence = text.lastIndexOf('```')

  if (firstNewline < 0 || lastFence <= firstNewline)
    return text

  return text.slice(firstNewline + 1, lastFence).trim()
}

function extractJsonObject(text: string): unknown {
  const candidate = stripCodeFence(text.trim())
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')

  if (start < 0 || end < start) {
    throw new FrictionValidationError('response', [
      { path: '(content)', message: 'must contain a JSON object' },
    ])
  }

  try {
    return JSON.parse(candidate.slice(start, end + 1))
  }
  catch (error) {
    throw new FrictionValidationError('response', [
      { path: '(content)', message: 'must contain valid JSON' },
    ], { cause: error })
  }
}

function toLlmFinding(
  finding: ReturnType<typeof parseLlmFrictionResponse>['findings'][number],
  index: number,
): Finding {
  return parseFrictionFinding({
    id: `llm-${index + 1}`,
    source: 'llm',
    kind: isInfrastructureCategory(finding.category)
      ? 'infrastructure'
      : 'friction',
    category: finding.category,
    severity: finding.severity,
    confidence: finding.confidence,
    title: finding.title,
    detail: finding.detail,
    ...(finding.suggestion
      ? { suggestion: finding.suggestion }
      : {}),
    evidence: finding.evidence,
  })
}

/**
 * Runs the rule signals first, then a second model pass over the recorded
 * trace. The model's JSON is schema-validated and every evidence reference is
 * checked against the real event stream before a finding is accepted.
 */
export async function analyzeFriction(
  trace: Trace,
  options: FrictionAnalyzerOptions,
): Promise<FrictionAnalysisResult> {
  const signalFindings = runFrictionSignals(trace.events, options.signalOptions)

  const response = await options.provider.complete({
    system: options.systemPrompt ?? FRICTION_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: buildFrictionAnalysisPrompt(trace),
      },
    ],
    tools: [],
    signal: options.signal,
  })

  const parsed = parseLlmFrictionResponse(
    extractJsonObject(response.message.content),
  )
  const mappedFindings = parsed.findings.map(toLlmFinding)
  const grounded = groundFindings(mappedFindings, trace.events)
  const findings = [
    ...signalFindings,
    ...grounded.findings,
  ]

  return {
    runId: trace.runId,
    findings,
    signalFindings,
    llmFindings: grounded.findings,
    droppedFindings: grounded.dropped,
    usage: response.usage,
    costUsd: estimateCostUsd(response.usage, options.provider.pricing),
    model: response.model,
    ...(response.modelVersion
      ? { modelVersion: response.modelVersion }
      : {}),
    promptVersion: FRICTION_PROMPT_VERSION,
  }
}
