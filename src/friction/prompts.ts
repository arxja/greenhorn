import type { Trace } from '../events/schema'
import { describeCategoriesForPrompt } from './taxonomy'

/**
 * Bumped whenever the analysis prompt changes so findings can be compared.
 */
export const FRICTION_PROMPT_VERSION = 'friction-analysis-v1'

const MAX_EVENT_STRING_CHARS = 2_000

export const FRICTION_SYSTEM_PROMPT = `You are a documentation friction analyst.

You receive a recorded Greenhorn run: a goal, setup documentation, an agent's
shell commands, their results, and an independent verification result.

Identify only friction that a maintainer could fix in the documentation or
environment. Use the fixed taxonomy below and nothing else.

${describeCategoriesForPrompt()}

Rules:
- Every finding MUST cite at least one event. Cite events by their exact "seq"
  number and "type" from the trace. Never invent an event.
- Prefer the smallest set of events that proves the finding.
- Do not report ordinary exploratory commands as friction unless their failure
  or repetition reveals a documentation problem.
- Classify sandbox, network, provider, or harness failures as
  infrastructure_failure, not as documentation friction.
- "confidence" is a number from 0 to 1 based on how strongly the evidence
  supports the finding.
- "severity" is "low", "medium", or "high" based on how much the friction
  blocks a new developer.
- Suggest a concrete documentation fix when you can.
- Return JSON only. Do not wrap it in prose.`

export interface FrictionPromptOptions {
  maxEventStringChars?: number
}

function truncateStrings(_key: string, value: unknown, maxChars: number): unknown {
  if (typeof value !== 'string')
    return value

  if (value.length <= maxChars)
    return value

  return `${value.slice(0, maxChars)}…[truncated ${value.length - maxChars} chars]`
}

function promptEvent(
  event: Trace['events'][number],
  maxChars: number,
): string {
  return JSON.stringify({
    seq: event.seq,
    type: event.type,
    timestamp: event.timestamp,
    data: event.data,
  }, (key, value) => truncateStrings(key, value, maxChars))
}

/**
 * Renders the trace as compact JSONL-like event lines. Long tool output is
 * truncated deterministically, and the original trace is never mutated.
 */
export function buildFrictionAnalysisPrompt(
  trace: Trace,
  options: FrictionPromptOptions = {},
): string {
  const maxChars = options.maxEventStringChars ?? MAX_EVENT_STRING_CHARS
  const eventLines = trace.events
    .map(event => promptEvent(event, maxChars))
    .join('\n')

  return `Analyze this Greenhorn run for documentation friction.

Run:
- runId: ${trace.runId}
- goal: ${trace.spec.goal}
- docsPath: ${trace.spec.docsPath}
- verifyCommand: ${trace.spec.verifyCommand}
- finalOutcome: ${trace.outcome ?? 'unknown'}

Event schema: { seq, type, timestamp, data }. Evidence must copy seq and type
exactly from the events below.

Events:
${eventLines}

Return exactly one JSON object with this shape:
{
  "findings": [
    {
      "category": "one category from the taxonomy",
      "severity": "low | medium | high",
      "confidence": 0.0,
      "title": "short finding",
      "detail": "what happened and why it is friction",
      "suggestion": "optional documentation fix",
      "evidence": [
        { "seq": 12, "eventType": "tool.result", "description": "why this event matters" }
      ]
    }
  ]
}`
}
